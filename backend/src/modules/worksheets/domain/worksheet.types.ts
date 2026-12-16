/**
 * The work sheet as the API sends and receives it (the frontend's `WorkSheet` has the same
 * shape). Dates are `YYYY-MM-DD` strings ('' when empty); date-times are UTC ISO strings.
 */

export type StageKey = string;
export type AssigneeSlot = 'ops' | 'tl' | 'tm';

/** Automatic signature: who did it, in what role, and when. */
export interface Stamp {
  userId: string;
  name: string;
  role: string;
  at: string;
}

export interface Contact {
  name: string;
  phone: string;
  email: string;
}

export interface PendingBill {
  ref: string;
  amount: number | null;
}

export interface HandedDocument {
  name: string;
  receivedOn: string;
}

export interface ReturnedItem {
  name: string;
  returnedOn: string;
}

export interface Filing {
  itFiledDate: string;
  ackNo: string;
  udin: string;
  udinDate: string;
  itrVSentDate: string;
  itVerified: 'yes' | 'no' | '';
  itVerifiedMode: string;
  itVerifiedDate: string;
}

export interface Tax {
  kind: 'payable' | 'refund' | '';
  amount: number | null;
  fy: string;
  paymentDate: string;
  paymentMode: string;
  receiptDate: string;
  receiptMode: string;
}

export interface CompletionStep {
  stamp: Stamp | null;
  comments: string;
}

export interface ChecklistItem {
  label: string;
  done: boolean;
}

export interface Completion {
  finished: CompletionStep;
  finalized: CompletionStep;
  documented: CompletionStep;
  checklist: ChecklistItem[];
  folderLocations: string[];
}

export type OfficeDecision = 'OK' | 'Rework' | 'Reject' | '';

export interface OfficeApproval {
  decision: OfficeDecision;
  stamp: Stamp | null;
  comments: string;
}

export interface Delivery {
  mode: string;
  items: string;
  date: string;
  receiverName: string;
  receiverPhone: string;
  invoiceNo: string;
  invoiceAmount: number | null;
  receiptAmount: number | null;
  receiptDate: string;
  receiptMode: string;
}

export type HistoryKind = 'create' | 'edit' | 'action' | 'reassign' | 'retarget' | 'credential';

export interface HistoryChange {
  label: string;
  from: string;
  to: string;
}

/** Append-only. Entries are never edited or removed; corrections are new entries. */
export interface HistoryEntry {
  id: string;
  at: string;
  userId: string;
  userName: string;
  role: string;
  kind: HistoryKind;
  label: string;
  fromStage: StageKey | null;
  toStage: StageKey | null;
  comment: string;
  changes: HistoryChange[];
}

export interface WorkSheet {
  id: string;
  /** The permanent Work No. (WS-0001...). */
  workNo: string;
  stage: StageKey;
  createdById: string;

  receivedDate: string;
  assignDate: string;
  targetDate: string;
  /** The agent (Masters > Agents) who referred the work; '' when none. */
  agentId: string;
  mobile: string;
  others: string;
  contacts: Contact[];

  assignedById: string | null;
  assignedOpsId: string | null;
  assignedTlId: string | null;
  assignedTmId: string | null;

  clientId: string;

  /** "Nature of work": one or more works of the Works master (ids, in the order chosen). */
  workIds: string[];
  requirements: string[];
  pendingBills: PendingBill[];
  documents: HandedDocument[];
  returned: ReturnedItem[];

  filing: Filing;
  tax: Tax;
  completion: Completion;
  officeApproval: OfficeApproval;
  delivery: Delivery;

  reworkCount: number;
  closedAt: string;
  history: HistoryEntry[];
}

export interface ActionPayload {
  comment?: string;
  targetDate?: string;
  assigneeId?: string;
}

export interface ReassignPayload {
  slot: AssigneeSlot;
  assigneeId: string;
  reason: string;
}

export interface RetargetPayload {
  targetDate: string;
  reason: string;
}

/** The caller as the workflow engine sees them (resolved by the server). */
export interface WorkflowActor {
  id: string;
  name: string;
  role: string;
  seesAll: boolean;
  permissions: ReadonlySet<string>;
  /** The user plus everyone who reports to them. */
  subtree: ReadonlySet<string>;
}

// ---------------------------------------------------------------------------- workflow config

export type SectionKey =
  'header' | 'client' | 'work' | 'documents' | 'filing' | 'tax' | 'documentation' | 'delivery';

export type ActionTone = 'primary' | 'neutral' | 'warn' | 'danger';
export type StampTarget = 'finished' | 'finalized' | 'documented';

export interface RequiredField {
  /** Dot path into the sheet, e.g. `delivery.receiverName`. Arrays must be non-empty. */
  path: string;
  label: string;
}

export interface ActionDef {
  key: string;
  label: string;
  icon: string;
  tone: ActionTone;
  to: StageKey;
  needs?: ('targetDate' | 'assignee')[];
  slot?: AssigneeSlot;
  commentRequired?: boolean;
  sendsBack?: boolean;
  stamp?: StampTarget;
  decision?: 'OK' | 'Rework' | 'Reject';
  requires?: RequiredField[];
}

export interface StageDef {
  key: StageKey;
  label: string;
  order: number;
  description: string;
  permission: string;
  actor: 'any' | AssigneeSlot;
  sections: SectionKey[];
  visibleToStageActors?: boolean;
  actions: ActionDef[];
  terminal?: boolean;
}

export interface SlotDef {
  slot: AssigneeSlot;
  label: string;
  /** Candidates are active users holding one of these positions, below the person assigning. */
  positionCodes: string[];
}

export interface WorkflowConfig {
  stages: StageDef[];
  lists: { deliveryModes: string[]; paymentModes: string[]; verifyModes: string[] };
  slots: SlotDef[];
  reassignPermission: string;
  retargetPermission: string;
  firstStage: StageKey;
  closedStage: StageKey;
  /** Documentation checklist copied onto every new sheet. */
  checklist: string[];
}
