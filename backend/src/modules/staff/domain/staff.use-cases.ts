import { Injectable } from '@nestjs/common';
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../../core/errors/app-error.js';
import type { Actor } from '../../access/domain/actor.js';
import {
  CountAuditEntriesByUserUseCase,
  RecordAuditUseCase,
} from '../../audit/domain/record-audit.use-case.js';
import {
  PrepareNewPasswordUseCase,
  RevokeUserSessionsUseCase,
  VerifyUserPasswordUseCase,
} from '../../auth/domain/password-use-cases.js';
import { CountUserClientFootprintUseCase } from '../../clients/domain/clients.use-cases.js';
import {
  FindPositionUseCase,
  ListPositionsUseCase,
} from '../../organization/domain/organization.use-cases.js';
import { PositionRecord } from '../../organization/domain/organization.records.js';
import { FindEmployeeForLoginUseCase } from '../../people/domain/people.use-cases.js';
import { FindActiveUserIdsUseCase } from '../../user/domain/active-users.use-cases.js';
import { normalizeUsername, usernameProblems } from '../../user/domain/username.js';
import { CountUserWorksheetFootprintUseCase } from '../../worksheets/domain/worksheets.use-cases.js';
import { NewStaff, StaffChanges, StaffListItem, StaffPage, StaffRecord } from './staff.records.js';
import { StaffRepository } from './staff.repository.js';

/**
 * Who may see and manage whom, decided on the SERVER:
 *  - Board and GM (`seesAll`) see and manage everyone;
 *  - everyone else sees themselves and their subtree (people who report to them, directly or
 *    indirectly) and manages only people BELOW them, never themselves.
 */
@Injectable()
export class StaffScope {
  constructor(private readonly staff: StaffRepository) {}

  /** null = unrestricted. */
  async visibleIds(actor: Actor): Promise<string[] | null> {
    return actor.seesAll ? null : this.staff.subtreeIds(actor.userId);
  }

  async assertVisible(actor: Actor, id: string): Promise<StaffRecord> {
    const user = await this.staff.findById(id);
    const visible = await this.visibleIds(actor);
    if (!user || (visible && !visible.includes(id))) throw new NotFoundError('User not found');
    return user;
  }

  /** The target must be visible AND manageable (below the actor, or any user for Board/GM). */
  async assertManageable(actor: Actor, id: string): Promise<StaffRecord> {
    const user = await this.assertVisible(actor, id);
    if (!actor.seesAll && id === actor.userId) {
      throw new ForbiddenError('You can only manage people who report to you');
    }
    return user;
  }
}

@Injectable()
export class ListStaffUseCase {
  constructor(
    private readonly staff: StaffRepository,
    private readonly scope: StaffScope,
  ) {}

  async execute(
    actor: Actor,
    query: { q: string | null; active: boolean | null; page: number; pageSize: number },
  ): Promise<Omit<StaffPage, 'items'> & { items: StaffListItem[] }> {
    const scopeIds = await this.scope.visibleIds(actor);
    const page = await this.staff.list({ ...query, scopeIds });
    return {
      ...page,
      items: page.items.map((u) => ({
        ...u,
        canManage: actor.seesAll || u.id !== actor.userId,
      })),
    };
  }
}

@Injectable()
export class GetStaffUseCase {
  constructor(private readonly scope: StaffScope) {}

  execute(actor: Actor, id: string): Promise<StaffRecord> {
    return this.scope.assertVisible(actor, id);
  }
}

/** Active staff within the caller's visibility, for manager and assignment dropdowns. */
@Injectable()
export class ListAssignableStaffUseCase {
  constructor(
    private readonly staff: StaffRepository,
    private readonly scope: StaffScope,
  ) {}

  async execute(actor: Actor): Promise<
    {
      id: string;
      name: string;
      username: string;
      employeeCode: string | null;
      positionId: string | null;
      positionName: string | null;
    }[]
  > {
    const scopeIds = await this.scope.visibleIds(actor);
    const page = await this.staff.list({
      q: null,
      active: true,
      scopeIds,
      page: 1,
      pageSize: 100,
    });
    return page.items.map((u) => ({
      id: u.id,
      name: u.name,
      username: u.username,
      employeeCode: u.employeeCode,
      positionId: u.positionId,
      positionName: u.positionName,
    }));
  }
}

/** Positions the caller may create people in: Board/GM any, others only directly below theirs. */
@Injectable()
export class ListCreatablePositionsUseCase {
  constructor(private readonly positions: ListPositionsUseCase) {}

  async execute(actor: Actor): Promise<string[]> {
    const all = await this.positions.execute();
    return creatable(actor, all).map((p) => p.id);
  }
}

function creatable(actor: Actor, positions: PositionRecord[]): PositionRecord[] {
  if (actor.seesAll) return positions;
  return positions.filter((p) => p.parentId !== null && p.parentId === actor.positionId);
}

export interface CreateStaffInput {
  /** Optional when a person is linked (default = its code, lower case); required otherwise. */
  username?: string | null;
  /** The People person this login belongs to (optional): an employee OR a CA/CMA article. */
  employeeId?: string | null;
  articleId?: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  dateOfBirth: string | null;
  dateOfJoining: string | null;
  positionId: string;
  managerId?: string | null;
  password?: string;
  generateTemporaryPassword?: boolean;
}

@Injectable()
export class CreateStaffUseCase {
  constructor(
    private readonly staff: StaffRepository,
    private readonly positions: FindPositionUseCase,
    private readonly listPositions: ListPositionsUseCase,
    private readonly activeIds: FindActiveUserIdsUseCase,
    private readonly preparePassword: PrepareNewPasswordUseCase,
    private readonly findEmployee: FindEmployeeForLoginUseCase,
  ) {}

  /** `temporaryPassword` is only present when it was generated; it is shown ONCE and never stored. */
  async execute(
    actor: Actor,
    input: CreateStaffInput,
  ): Promise<{ user: StaffRecord; temporaryPassword: string | null }> {
    const all = await this.listPositions.execute();
    const position = all.find((p) => p.id === input.positionId);
    if (!position) throw new ValidationError('The position does not exist', 'UNKNOWN_REFERENCE');
    if (!creatable(actor, all).some((p) => p.id === position.id)) {
      throw new ForbiddenError('You can only create users in the position directly below yours');
    }

    // The login's person (optional: an employee OR a CA/CMA article) gives the default
    // username: its code in lower case.
    if (input.employeeId && input.articleId) {
      throw new ValidationError('Link the login to an employee or an article, not both');
    }
    const person = input.employeeId
      ? await this.findEmployee.execute(input.employeeId, 'employee')
      : input.articleId
        ? await this.findEmployee.execute(input.articleId, 'article')
        : null;
    if ((input.employeeId || input.articleId) && !person?.active) {
      throw new ValidationError(
        'The person does not exist or is no longer active',
        'UNKNOWN_REFERENCE',
      );
    }
    // New people report to the creator; only Board/GM may choose another manager. When Board/GM
    // give none, the login of the person's People reporting manager is used (if it has one).
    let managerId: string | null = actor.userId;
    if (actor.seesAll) {
      managerId =
        input.managerId !== undefined
          ? input.managerId
          : person?.reportingManagerId
            ? await this.staff.findActiveIdByEmployee(person.reportingManagerId)
            : null;
    }
    if (managerId && !(await this.activeIds.execute([managerId])).length) {
      throw new ValidationError('The manager must be an active staff member', 'UNKNOWN_REFERENCE');
    }

    const employeeId = input.employeeId ? (person?.id ?? null) : null;
    const articleId = input.articleId ? (person?.id ?? null) : null;
    const username = normalizeUsername(input.username ?? person?.code ?? '');
    if (!username) {
      throw new ValidationError(
        'A username is required when no person is linked',
        'USERNAME_REQUIRED',
      );
    }
    const problems = usernameProblems(username, person?.code ?? null);
    if (problems.length) {
      throw new ValidationError(`Username: ${problems.join('; ')}.`, 'INVALID_USERNAME');
    }

    const prepared = await this.preparePassword.execute({
      password: input.password,
      generate: input.generateTemporaryPassword,
      username,
      email: input.email,
      name: input.name,
    });

    const record: NewStaff = {
      username,
      employeeId,
      articleId,
      name: input.name,
      email: input.email,
      phone: input.phone,
      // Not typed in the dialog any more: taken from the linked People record when not given.
      address: input.address ?? person?.address ?? null,
      dateOfBirth: input.dateOfBirth ?? person?.dateOfBirth ?? null,
      dateOfJoining: input.dateOfJoining ?? person?.dateOfJoining ?? null,
      positionId: position.id,
      managerId,
      passwordHash: prepared.hash,
      roleId: position.roleId,
      homeBranchId: actor.homeBranchId,
      // All-branches positions need no access rows; others get the creator's home branch.
      branchAccessIds: position.allBranches || !actor.homeBranchId ? [] : [actor.homeBranchId],
    };
    const user = await this.staff.create(record, {
      action: 'user.create',
      userId: actor.userId,
      // Never the password, generated or not.
      changes: {
        username,
        employeeId,
        articleId,
        email: input.email,
        name: input.name,
        positionId: position.id,
        managerId,
        temporaryPassword: prepared.generated,
      },
    });
    return { user, temporaryPassword: prepared.generated ? prepared.plain : null };
  }
}

@Injectable()
export class UpdateStaffUseCase {
  constructor(
    private readonly staff: StaffRepository,
    private readonly scope: StaffScope,
    private readonly positions: FindPositionUseCase,
    private readonly activeIds: FindActiveUserIdsUseCase,
  ) {}

  async execute(actor: Actor, id: string, input: StaffChanges): Promise<StaffRecord> {
    const current = await this.scope.assertManageable(actor, id);

    const movesPerson =
      (input.positionId !== undefined && input.positionId !== current.positionId) ||
      (input.managerId !== undefined && input.managerId !== current.managerId);
    if (movesPerson && !(actor.seesAll && actor.permissions.has('position.move'))) {
      throw new ForbiddenError('Only the Board can change a person’s position or manager');
    }

    let roleId: string | null | undefined;
    if (input.positionId !== undefined && input.positionId !== current.positionId) {
      const position = await this.positions.execute(input.positionId);
      if (!position) throw new ValidationError('The position does not exist', 'UNKNOWN_REFERENCE');
      roleId = position.roleId;
    }
    if (input.managerId) {
      const subtree = await this.staff.subtreeIds(id);
      if (subtree.includes(input.managerId)) {
        throw new ValidationError(
          'A person cannot report to themselves or to one of their own reports',
          'ORG_CYCLE',
        );
      }
      if (!(await this.activeIds.execute([input.managerId])).length) {
        throw new ValidationError(
          'The manager must be an active staff member',
          'UNKNOWN_REFERENCE',
        );
      }
    }

    const changed = (Object.keys(input) as (keyof StaffChanges)[]).filter(
      (key) =>
        input[key] !== undefined &&
        input[key] !== (current as unknown as Record<string, unknown>)[key],
    );
    return this.staff.update(
      id,
      { ...input, ...(roleId !== undefined ? { roleId } : {}) },
      {
        action: 'user.update',
        userId: actor.userId,
        changes: {
          fields: changed,
          before: Object.fromEntries(
            changed.map((k) => [k, (current as unknown as Record<string, unknown>)[k]]),
          ),
          after: Object.fromEntries(changed.map((k) => [k, input[k]])),
        },
      },
    );
  }
}

/** Deactivate (ends every session at once) or reactivate. Not for yourself. */
@Injectable()
export class SetStaffActiveUseCase {
  constructor(
    private readonly staff: StaffRepository,
    private readonly scope: StaffScope,
    private readonly revokeSessions: RevokeUserSessionsUseCase,
  ) {}

  async execute(actor: Actor, id: string, active: boolean): Promise<void> {
    const user = await this.scope.assertManageable(actor, id);
    if (id === actor.userId) throw new ForbiddenError('You cannot deactivate yourself');
    if (user.active === active) return;
    // The status flip alone already kills sessions (the per-request check needs an ACTIVE user);
    // revoking the sessions as well removes the refresh tokens so nothing can come back. Status,
    // audit row and revoke are ONE transaction: a failure leaves all three unchanged.
    await this.staff.setStatus(
      id,
      active ? 'ACTIVE' : 'DISABLED',
      {
        action: active ? 'user.reactivate' : 'user.deactivate',
        userId: actor.userId,
        changes: { username: user.username },
      },
      active ? undefined : (tx) => this.revokeSessions.executeIn(tx, id, 'user_deactivated'),
    );
  }
}

/**
 * Delete only a row created by mistake. "History" = the person manages someone, created or is
 * assigned to a client, or appears in the audit log as an actor (logins included). Work sheets
 * will be added to this check when that module reaches the database. The SERVER decides: a
 * person with history gets 409 and must be deactivated instead. The username is released.
 */
@Injectable()
export class DeleteStaffUseCase {
  constructor(
    private readonly staff: StaffRepository,
    private readonly scope: StaffScope,
    private readonly clientFootprint: CountUserClientFootprintUseCase,
    private readonly worksheetFootprint: CountUserWorksheetFootprintUseCase,
    private readonly auditFootprint: CountAuditEntriesByUserUseCase,
    private readonly revokeSessions: RevokeUserSessionsUseCase,
  ) {}

  async execute(actor: Actor, id: string): Promise<void> {
    const user = await this.scope.assertManageable(actor, id);
    if (id === actor.userId) throw new ForbiddenError('You cannot delete yourself');

    const [reports, clients, sheets, audit] = await Promise.all([
      this.staff.countReports(id),
      this.clientFootprint.execute(id),
      this.worksheetFootprint.execute(id),
      this.auditFootprint.execute(id),
    ]);
    const reasons = [
      reports ? `manages ${reports} ${reports === 1 ? 'person' : 'people'}` : null,
      clients ? 'is linked to clients' : null,
      sheets ? 'is on work sheets' : null,
      audit ? 'has recorded activity' : null,
    ].filter((r): r is string => r !== null);
    if (reasons.length) {
      throw new ConflictError(
        `${user.name} has history (${reasons.join(', ')}), so they cannot be deleted. Deactivate them instead.`,
        'HAS_HISTORY',
      );
    }
    // Delete, audit row and session revoke are ONE transaction.
    await this.staff.softDelete(
      id,
      {
        action: 'user.delete',
        userId: actor.userId,
        changes: { username: user.username, email: user.email },
      },
      (tx) => this.revokeSessions.executeIn(tx, id, 'user_deleted'),
    );
  }
}

/**
 * Who a holder of `users.reset_password` may reset: anyone in the tenant EXCEPT themselves and
 * the people above them (their managers, directly or indirectly) and, unless they see everyone
 * themselves, the Board/GM positions. Not tied to the reporting subtree, so HR can do it.
 */
@Injectable()
export class PasswordResetScope {
  constructor(private readonly staff: StaffRepository) {}

  async excluded(actor: Actor): Promise<string[]> {
    return [actor.userId, ...(await this.staff.managerChainIds(actor.userId))];
  }

  async assertResettable(actor: Actor, id: string): Promise<StaffRecord> {
    const user = await this.staff.findById(id);
    if (!user) throw new NotFoundError('User not found');
    if (id === actor.userId) {
      throw new ForbiddenError('Use "change password" to change your own password');
    }
    if ((await this.excluded(actor)).includes(id) || (user.seesAll && !actor.seesAll)) {
      throw new ForbiddenError('You cannot reset the password of someone above you');
    }
    return user;
  }
}

/** The people the caller may reset (Password Manager list). */
@Injectable()
export class ListResettableStaffUseCase {
  constructor(
    private readonly staff: StaffRepository,
    private readonly scope: PasswordResetScope,
  ) {}

  async execute(
    actor: Actor,
    query: { q: string | null; active: boolean | null; page: number; pageSize: number },
  ): Promise<StaffPage> {
    return this.staff.list({
      ...query,
      scopeIds: null,
      excludeIds: await this.scope.excluded(actor),
      excludeSeesAll: !actor.seesAll,
    });
  }
}

/**
 * An admin changes someone's username (never their own here). Same "who may manage whom" rule as
 * other edits; audited with before/after in the same transaction.
 */
@Injectable()
export class ChangeStaffUsernameUseCase {
  constructor(
    private readonly staff: StaffRepository,
    private readonly scope: StaffScope,
  ) {}

  async execute(actor: Actor, id: string, rawUsername: string): Promise<StaffRecord> {
    const user = await this.scope.assertManageable(actor, id);
    if (id === actor.userId) throw new ForbiddenError('You cannot change your own username');
    const username = normalizeUsername(rawUsername);
    const problems = usernameProblems(username, user.employeeCode);
    if (problems.length) {
      throw new ValidationError(`Username: ${problems.join('; ')}.`, 'INVALID_USERNAME');
    }
    if (username === user.username) return user;
    return this.staff.setUsername(id, username, {
      action: 'user.username.change',
      userId: actor.userId,
      changes: { before: user.username, after: username },
    });
  }
}

/**
 * A holder of `users.reset_password` issues a new temporary password (see PasswordResetScope for
 * who may be reset). The admin re-enters their own password first. The temporary password is
 * generated by the server, returned ONCE and never stored or logged; the person must choose their
 * own at next login (mustChangePassword) and every session of theirs ends now. No email is sent.
 */
@Injectable()
export class ResetStaffPasswordUseCase {
  constructor(
    private readonly staff: StaffRepository,
    private readonly scope: PasswordResetScope,
    private readonly verifyPassword: VerifyUserPasswordUseCase,
    private readonly preparePassword: PrepareNewPasswordUseCase,
    private readonly revokeSessions: RevokeUserSessionsUseCase,
    private readonly audit: RecordAuditUseCase,
  ) {}

  async execute(
    actor: Actor,
    id: string,
    input: { currentPassword: string },
  ): Promise<{ temporaryPassword: string }> {
    const user = await this.scope.assertResettable(actor, id);
    if (!user.active) throw new ConflictError('Reactivate the person first', 'USER_INACTIVE');

    if (!(await this.verifyPassword.execute(actor.userId, input.currentPassword))) {
      await this.audit.execute({
        action: 'user.password.reset.denied',
        entity: 'user',
        entityId: id,
        userId: actor.userId,
        changes: { reason: 'wrong_password', username: user.username },
      });
      throw new AppError('INVALID_PASSWORD', 'Your password is incorrect', 403);
    }

    const prepared = await this.preparePassword.execute({
      generate: true,
      username: user.username,
      email: user.email,
      name: user.name,
    });
    // ONE transaction: new hash + mustChangePassword, the audit row and the revoke of every
    // session. If any step fails, the old password and sessions stay exactly as they were.
    await this.staff.setPassword(
      id,
      prepared.hash,
      {
        action: 'user.password.reset',
        userId: actor.userId,
        // Never the password itself.
        changes: { username: user.username },
      },
      (tx) => this.revokeSessions.executeIn(tx, id, 'password_reset'),
    );
    return { temporaryPassword: prepared.plain };
  }
}
