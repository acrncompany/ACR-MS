import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, catchError, tap, throwError } from 'rxjs';
import { SessionService } from '../../../core/auth/session.service';
import { AppConfigService } from '../../../core/config/app-config.service';
import { apiErrorMessage } from '../../../core/http/api-error';
import {
  ActionPayload,
  Actor,
  AssigneeSlot,
  ReassignPayload,
  RetargetPayload,
  WorkSheet,
} from '../domain/worksheet.models';
import { Assignee, NewWorksheetInput, WorksheetRepository } from '../domain/worksheet.repository';
import { WorkflowConfig } from '../domain/workflow.models';

const EMPTY_WORKFLOW: WorkflowConfig = {
  stages: [],
  lists: { deliveryModes: [], paymentModes: [], verifyModes: [] },
  slots: [],
  reassignPermission: '',
  retargetPermission: '',
  firstStage: '',
  closedStage: '',
  checklist: [],
};

interface SheetList {
  items: WorkSheet[];
  people: Assignee[];
  /** The signed-in user and everyone below them (to mirror whose sheets they may act on). */
  subtree: string[];
}

/** The editable sections of a sheet, as `PATCH /worksheets/:id` takes them. */
function sectionsOf(d: WorkSheet) {
  return {
    receivedDate: d.receivedDate,
    assignDate: d.assignDate,
    targetDate: d.targetDate,
    agentId: d.agentId,
    mobile: d.mobile,
    others: d.others,
    contacts: d.contacts,
    clientId: d.clientId,
    workIds: d.workIds,
    requirements: d.requirements,
    pendingBills: d.pendingBills,
    documents: d.documents,
    returned: d.returned,
    filing: d.filing,
    tax: d.tax,
    delivery: d.delivery,
    documentation: {
      checklist: d.completion.checklist,
      folderLocations: d.completion.folderLocations,
    },
  };
}

/**
 * Work sheets on the backend (`/worksheets`). The server applies the hierarchy visibility, runs
 * the workflow and writes the append-only history; this class only keeps the latest list.
 */
@Injectable()
export class ApiWorksheetRepository extends WorksheetRepository {
  private readonly http = inject(HttpClient);
  private readonly config = inject(AppConfigService);
  private readonly session = inject(SessionService);

  private readonly workflowState = signal<WorkflowConfig>(EMPTY_WORKFLOW);
  private readonly sheetsState = signal<WorkSheet[]>([]);
  private readonly subtree = signal<string[]>([]);
  private readonly names = signal<Record<string, string>>({});
  private readonly candidates = signal<Record<AssigneeSlot, Assignee[]>>({
    ops: [],
    tl: [],
    tm: [],
  });

  override readonly workflow = this.workflowState.asReadonly();
  override readonly sheets = this.sheetsState.asReadonly();
  override readonly actor = computed<Actor | null>(() => {
    const user = this.session.user();
    return user
      ? {
          id: user.id,
          name: user.name,
          role: user.role,
          roleId: user.roleId,
          seesAll: user.seesAll,
          permissions: user.permissions,
          subtree: new Set([user.id, ...this.subtree()]),
        }
      : null;
  });

  constructor() {
    super();
    this.http
      .get<WorkflowConfig>(`${this.base}/workflow`)
      .subscribe((w) => this.workflowState.set(w));
    this.http.get<Record<AssigneeSlot, Assignee[]>>(`${this.base}/assignees`).subscribe((c) => {
      this.candidates.set(c);
      this.remember(Object.values(c).flat());
    });
    this.reload();
  }

  private get base(): string {
    return `${this.config.config.api.baseUrl}/worksheets`;
  }

  private remember(people: Assignee[]): void {
    this.names.update((n) => ({ ...n, ...Object.fromEntries(people.map((p) => [p.id, p.name])) }));
  }

  private reload(): void {
    this.http.get<SheetList>(this.base).subscribe((list) => {
      this.remember(list.people);
      this.subtree.set(list.subtree);
      this.sheetsState.set(list.items);
    });
  }

  /** Keeps the list current after a change, and turns HTTP errors into readable messages. */
  private send<T>(source: Observable<T>): Observable<T> {
    return source.pipe(
      tap(() => this.reload()),
      catchError((e: unknown) => throwError(() => new Error(apiErrorMessage(e)))),
    );
  }

  nameOf(userId: string | null): string {
    return (userId && this.names()[userId]) || '—';
  }

  assignees(slot: AssigneeSlot): Assignee[] {
    return this.candidates()[slot];
  }

  create(input: NewWorksheetInput): Observable<WorkSheet> {
    return this.send(this.http.post<WorkSheet>(this.base, input));
  }

  saveSections(draft: WorkSheet): Observable<WorkSheet> {
    return this.send(this.http.patch<WorkSheet>(`${this.base}/${draft.id}`, sectionsOf(draft)));
  }

  perform(id: string, actionKey: string, payload: ActionPayload): Observable<WorkSheet> {
    return this.send(this.http.post<WorkSheet>(`${this.base}/${id}/actions/${actionKey}`, payload));
  }

  reassign(id: string, payload: ReassignPayload): Observable<WorkSheet> {
    return this.send(this.http.post<WorkSheet>(`${this.base}/${id}/reassign`, payload));
  }

  retarget(id: string, payload: RetargetPayload): Observable<WorkSheet> {
    return this.send(this.http.post<WorkSheet>(`${this.base}/${id}/retarget`, payload));
  }

  logCredentialReveal(id: string, fieldLabel: string): Observable<void> {
    return this.send(this.http.post<void>(`${this.base}/${id}/credential-reveals`, { fieldLabel }));
  }
}
