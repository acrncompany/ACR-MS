import { Injectable } from '@nestjs/common';
import { ForbiddenError, NotFoundError, ValidationError } from '../../../core/errors/app-error.js';
import type { Actor } from '../../access/domain/actor.js';
import { FindClientBranchUseCase } from '../../clients/domain/clients.use-cases.js';
import {
  FindUserSummariesUseCase,
  GetUserSubtreeUseCase,
  ListActiveUsersInPositionsUseCase,
} from '../../user/domain/active-users.use-cases.js';
import { WORKFLOW_CONFIG } from './workflow.config.js';
import {
  SECTION_LABELS,
  applyAction,
  applyReassign,
  applyRetarget,
  applySectionEdit,
  availableActions,
  canActAtStage,
  canReassign,
  canRetarget,
  canSee,
  editableSections,
  historyEntry,
  validateAction,
} from './workflow-engine.js';
import { emptySheet } from './worksheet.factory.js';
import {
  ActionPayload,
  AssigneeSlot,
  ReassignPayload,
  RetargetPayload,
  WorkflowActor,
  WorkflowConfig,
  WorkSheet,
} from './worksheet.types.js';
import { LoadedSheet, SheetScope, WorksheetsRepository } from './worksheets.repository.js';

const NOT_FOUND = 'Work sheet not found';

export interface Person {
  id: string;
  name: string;
}

/** What the creation page may send (the intake sections). */
export type NewSheetInput = Pick<
  WorkSheet,
  | 'clientId'
  | 'receivedDate'
  | 'assignDate'
  | 'targetDate'
  | 'agentId'
  | 'mobile'
  | 'others'
  | 'contacts'
  | 'workIds'
  | 'requirements'
  | 'pendingBills'
  | 'documents'
  | 'returned'
>;

/** The editable parts of a sheet; the server keeps only what the caller's stage allows. */
export type SheetSectionsInput = Partial<
  NewSheetInput & Pick<WorkSheet, 'filing' | 'tax' | 'delivery'>
> & {
  documentation?: Pick<WorkSheet['completion'], 'checklist' | 'folderLocations'>;
};

/**
 * Resolves the caller for the workflow engine (name, role, reporting subtree) and the
 * visibility scope. Board and GM (`seesAll`) see everything; everyone else sees the sheets that
 * involve themselves or anyone below them, plus every sheet in a stage they act at when that
 * stage is open to its actors (intake, delivery).
 */
@Injectable()
export class WorksheetAccess {
  readonly config: WorkflowConfig = WORKFLOW_CONFIG;

  constructor(
    private readonly summaries: FindUserSummariesUseCase,
    private readonly subtree: GetUserSubtreeUseCase,
    private readonly inPositions: ListActiveUsersInPositionsUseCase,
  ) {}

  async actor(actor: Actor): Promise<WorkflowActor> {
    const [[me], subtree] = await Promise.all([
      this.summaries.execute([actor.userId]),
      actor.seesAll ? Promise.resolve([actor.userId]) : this.subtree.execute(actor.userId),
    ]);
    return {
      id: actor.userId,
      name: me?.name ?? '',
      role: me?.positionName ?? '',
      seesAll: actor.seesAll,
      permissions: actor.permissions,
      subtree: new Set(subtree),
    };
  }

  scope(actor: WorkflowActor): SheetScope {
    return {
      participantIds: actor.seesAll ? null : [...actor.subtree],
      openStages: this.config.stages
        .filter((s) => s.visibleToStageActors && actor.permissions.has(s.permission))
        .map((s) => s.key),
    };
  }

  /** People the actor may put in a slot: active, holding the slot's position, below them. */
  async candidates(actor: WorkflowActor, slot: AssigneeSlot): Promise<Person[]> {
    const def = this.config.slots.find((s) => s.slot === slot);
    if (!def) return [];
    const users = await this.inPositions.execute(def.positionCodes);
    return users
      .filter((u) => actor.seesAll || (u.id !== actor.id && actor.subtree.has(u.id)))
      .map((u) => ({ id: u.id, name: u.name }));
  }

  /** Names of users, for the history ("from" / "to" of an assignment). */
  async names(ids: (string | null | undefined)[]): Promise<(id: string) => string> {
    const list = await this.summaries.execute(ids.filter((id): id is string => !!id));
    const map = new Map(list.map((u) => [u.id, u.name]));
    return (id: string) => map.get(id) ?? '—';
  }

  async people(ids: (string | null | undefined)[]): Promise<Person[]> {
    const list = await this.summaries.execute(ids.filter((id): id is string => !!id));
    return list.map((u) => ({ id: u.id, name: u.name }));
  }
}

/** Loads a sheet the caller may see, or 404 (never reveals that a hidden sheet exists). */
async function loadVisible(
  repo: WorksheetsRepository,
  access: WorksheetAccess,
  me: WorkflowActor,
  id: string,
): Promise<LoadedSheet> {
  const loaded = await repo.findById(id);
  if (!loaded || !canSee(loaded.sheet, me, access.config)) throw new NotFoundError(NOT_FOUND);
  return loaded;
}

@Injectable()
export class GetWorkflowUseCase {
  constructor(private readonly access: WorksheetAccess) {}

  execute(): WorkflowConfig {
    return this.access.config;
  }
}

@Injectable()
export class ListWorksheetsUseCase {
  constructor(
    private readonly repo: WorksheetsRepository,
    private readonly access: WorksheetAccess,
  ) {}

  /**
   * `subtree` (the caller and everyone below them) lets the UI mirror whose sheets the caller may
   * act on; the server still decides.
   */
  async execute(
    actor: Actor,
  ): Promise<{ items: WorkSheet[]; people: Person[]; subtree: string[] }> {
    const me = await this.access.actor(actor);
    const items = await this.repo.list(this.access.scope(me));
    const people = await this.access.people(
      items.flatMap((s) => [
        s.createdById,
        s.assignedById,
        s.assignedOpsId,
        s.assignedTlId,
        s.assignedTmId,
      ]),
    );
    return { items, people, subtree: [...me.subtree] };
  }
}

/** Assignment candidates for every slot (the dialogs pick from these). */
@Injectable()
export class ListAssigneesUseCase {
  constructor(private readonly access: WorksheetAccess) {}

  async execute(actor: Actor): Promise<Record<AssigneeSlot, Person[]>> {
    const me = await this.access.actor(actor);
    const [ops, tl, tm] = await Promise.all(
      (['ops', 'tl', 'tm'] as const).map((slot) => this.access.candidates(me, slot)),
    );
    return { ops, tl, tm };
  }
}

@Injectable()
export class CreateWorksheetUseCase {
  constructor(
    private readonly repo: WorksheetsRepository,
    private readonly access: WorksheetAccess,
    private readonly clientBranch: FindClientBranchUseCase,
  ) {}

  async execute(actor: Actor, input: NewSheetInput): Promise<WorkSheet> {
    const me = await this.access.actor(actor);
    const config = this.access.config;
    const branchId = await this.clientBranch.execute(input.clientId);
    if (!branchId) throw new ValidationError('Unknown client', 'UNKNOWN_REFERENCE');

    const now = new Date().toISOString();
    const sheet = emptySheet(config.firstStage, me.id, config.checklist);
    Object.assign(sheet, structuredClone(input));
    if (!sheet.receivedDate) sheet.receivedDate = now.slice(0, 10);
    sheet.history.push(
      historyEntry('', me, now, {
        kind: 'create',
        label: 'Work sheet created',
        toStage: config.firstStage,
      }),
    );
    return this.repo.create(
      { sheet, branchId },
      {
        action: 'worksheet.create',
        userId: me.id,
        changes: { clientId: input.clientId, workIds: input.workIds },
      },
    );
  }
}

@Injectable()
export class SaveWorksheetUseCase {
  constructor(
    private readonly repo: WorksheetsRepository,
    private readonly access: WorksheetAccess,
    private readonly clientBranch: FindClientBranchUseCase,
  ) {}

  async execute(actor: Actor, id: string, input: SheetSectionsInput): Promise<WorkSheet> {
    const me = await this.access.actor(actor);
    const config = this.access.config;
    const loaded = await loadVisible(this.repo, this.access, me, id);
    const current = loaded.sheet;

    const { documentation, ...fields } = input;
    const draft: WorkSheet = { ...structuredClone(current), ...structuredClone(fields) };
    if (documentation) {
      // Only the ticks change: the checklist labels come from the workflow, never from a body.
      draft.completion = {
        ...current.completion,
        checklist: current.completion.checklist.map((item) => ({
          label: item.label,
          done: documentation.checklist.find((d) => d.label === item.label)?.done ?? item.done,
        })),
        folderLocations: documentation.folderLocations,
      };
    }
    // The assign and target dates are editable at any stage, but only by whoever acts there.
    if (!canActAtStage(current, me, config)) {
      draft.assignDate = current.assignDate;
      draft.targetDate = current.targetDate;
    }

    const { sheet, changed } = applySectionEdit(
      current,
      draft,
      editableSections(current, me, config),
    );
    if (!changed.length) return current;
    if (!sheet.workIds.length) throw new ValidationError('Choose at least one nature of work.');

    let branchId = loaded.branchId;
    if (sheet.clientId !== current.clientId) {
      const branch = await this.clientBranch.execute(sheet.clientId);
      if (!branch) throw new ValidationError('Unknown client', 'UNKNOWN_REFERENCE');
      branchId = branch;
    }
    const historyFrom = sheet.history.length;
    sheet.history.push(
      historyEntry('', me, new Date().toISOString(), {
        kind: 'edit',
        label: `Saved ${changed.map((s) => SECTION_LABELS[s]).join(', ')}`,
        fromStage: sheet.stage,
        toStage: sheet.stage,
      }),
    );
    return this.repo.save(loaded, sheet, branchId, historyFrom, {
      action: 'worksheet.update',
      userId: me.id,
      changes: { workNo: current.workNo, sections: changed },
    });
  }
}

@Injectable()
export class PerformWorksheetActionUseCase {
  constructor(
    private readonly repo: WorksheetsRepository,
    private readonly access: WorksheetAccess,
  ) {}

  async execute(
    actor: Actor,
    id: string,
    actionKey: string,
    payload: ActionPayload,
  ): Promise<WorkSheet> {
    const me = await this.access.actor(actor);
    const config = this.access.config;
    const loaded = await loadVisible(this.repo, this.access, me, id);
    const current = loaded.sheet;
    const action = availableActions(current, me, config).find((a) => a.key === actionKey);
    if (!action) throw new ForbiddenError('You cannot do that at this stage.');
    const problem = validateAction(current, action, payload);
    if (problem) throw new ValidationError(problem);
    if (action.slot && payload.assigneeId) {
      const candidates = await this.access.candidates(me, action.slot);
      if (!candidates.some((c) => c.id === payload.assigneeId)) {
        throw new ValidationError('That person cannot be assigned here.');
      }
    }
    const nameOf = await this.access.names([
      payload.assigneeId,
      current.assignedOpsId,
      current.assignedTlId,
      current.assignedTmId,
    ]);
    const sheet = applyAction(
      current,
      action,
      payload,
      me,
      new Date().toISOString(),
      config,
      '',
      nameOf,
    );
    return this.repo.save(loaded, sheet, loaded.branchId, current.history.length, {
      action: 'worksheet.action',
      userId: me.id,
      changes: { workNo: current.workNo, action: action.key, from: current.stage, to: sheet.stage },
    });
  }
}

@Injectable()
export class ReassignWorksheetUseCase {
  constructor(
    private readonly repo: WorksheetsRepository,
    private readonly access: WorksheetAccess,
  ) {}

  async execute(actor: Actor, id: string, payload: ReassignPayload): Promise<WorkSheet> {
    const me = await this.access.actor(actor);
    const config = this.access.config;
    const loaded = await loadVisible(this.repo, this.access, me, id);
    const current = loaded.sheet;
    if (!canReassign(current, me, config)) {
      throw new ForbiddenError('You cannot reassign this sheet.');
    }
    const candidates = await this.access.candidates(me, payload.slot);
    if (!candidates.some((c) => c.id === payload.assigneeId)) {
      throw new ValidationError('That person cannot be assigned here.');
    }
    const field = SLOT_FIELDS[payload.slot];
    const nameOf = await this.access.names([payload.assigneeId, current[field]]);
    const sheet = applyReassign(current, payload, me, new Date().toISOString(), config, '', nameOf);
    return this.repo.save(loaded, sheet, loaded.branchId, current.history.length, {
      action: 'worksheet.reassign',
      userId: me.id,
      changes: {
        workNo: current.workNo,
        slot: payload.slot,
        from: current[field],
        to: payload.assigneeId,
      },
    });
  }
}

const SLOT_FIELDS = {
  ops: 'assignedOpsId',
  tl: 'assignedTlId',
  tm: 'assignedTmId',
} as const satisfies Record<AssigneeSlot, keyof WorkSheet>;

@Injectable()
export class RetargetWorksheetUseCase {
  constructor(
    private readonly repo: WorksheetsRepository,
    private readonly access: WorksheetAccess,
  ) {}

  async execute(actor: Actor, id: string, payload: RetargetPayload): Promise<WorkSheet> {
    const me = await this.access.actor(actor);
    const loaded = await loadVisible(this.repo, this.access, me, id);
    const current = loaded.sheet;
    if (!canRetarget(current, me, this.access.config)) {
      throw new ForbiddenError('You cannot re-target this sheet.');
    }
    const sheet = applyRetarget(current, payload, me, new Date().toISOString(), '');
    return this.repo.save(loaded, sheet, loaded.branchId, current.history.length, {
      action: 'worksheet.retarget',
      userId: me.id,
      changes: { workNo: current.workNo, from: current.targetDate, to: payload.targetDate },
    });
  }
}

/** Records in the sheet's history that a client credential was opened from it. */
@Injectable()
export class LogWorksheetCredentialRevealUseCase {
  constructor(
    private readonly repo: WorksheetsRepository,
    private readonly access: WorksheetAccess,
  ) {}

  async execute(actor: Actor, id: string, fieldLabel: string): Promise<void> {
    const me = await this.access.actor(actor);
    const { sheet } = await loadVisible(this.repo, this.access, me, id);
    await this.repo.appendHistory(
      id,
      historyEntry('', me, new Date().toISOString(), {
        kind: 'credential',
        label: `Revealed client credential: ${fieldLabel}`,
        fromStage: sheet.stage,
        toStage: sheet.stage,
      }),
      {
        action: 'worksheet.credential_reveal',
        userId: me.id,
        changes: { workNo: sheet.workNo, field: fieldLabel },
      },
    );
  }
}

/** Part of the staff "has history" check: work sheets a person created, holds or acted on. */
@Injectable()
export class CountUserWorksheetFootprintUseCase {
  constructor(private readonly repo: WorksheetsRepository) {}

  execute(userId: string): Promise<number> {
    return this.repo.countTouchedBy(userId);
  }
}
