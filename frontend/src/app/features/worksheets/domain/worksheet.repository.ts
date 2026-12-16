import { Signal } from '@angular/core';
import { Observable } from 'rxjs';
import {
  Actor,
  ActionPayload,
  AssigneeSlot,
  ReassignPayload,
  RetargetPayload,
  WorkSheet,
} from './worksheet.models';
import { WorkflowConfig } from './workflow.models';

/** What the creation page sends; the server issues the work number and the id. */
export type NewWorksheetInput = Pick<WorkSheet, 'clientId' | 'workIds'> &
  Partial<
    Pick<
      WorkSheet,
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
    >
  >;

export interface Assignee {
  id: string;
  name: string;
}

/**
 * Work sheets. `sheets` contains only what the signed-in user may see: the backend applies the
 * hierarchy visibility and re-checks every transition and permission.
 */
export abstract class WorksheetRepository {
  abstract readonly workflow: Signal<WorkflowConfig>;
  abstract readonly sheets: Signal<WorkSheet[]>;
  /** The signed-in user as the workflow engine sees them; null when signed out. */
  abstract readonly actor: Signal<Actor | null>;

  abstract nameOf(userId: string | null): string;
  /** People the signed-in user may assign to a slot (below them in the hierarchy). */
  abstract assignees(slot: AssigneeSlot): Assignee[];

  abstract create(input: NewWorksheetInput): Observable<WorkSheet>;
  /** Saves the editable sections of `draft`; the server ignores everything else. */
  abstract saveSections(draft: WorkSheet): Observable<WorkSheet>;
  abstract perform(id: string, actionKey: string, payload: ActionPayload): Observable<WorkSheet>;
  abstract reassign(id: string, payload: ReassignPayload): Observable<WorkSheet>;
  abstract retarget(id: string, payload: RetargetPayload): Observable<WorkSheet>;
  /** Records in the sheet's history that a client credential was opened from it. */
  abstract logCredentialReveal(id: string, fieldLabel: string): Observable<void>;
}
