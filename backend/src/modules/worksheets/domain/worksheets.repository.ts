import { HistoryEntry, WorkSheet } from './worksheet.types.js';

/** Which sheets a caller may see (hierarchy visibility, decided by the use case). */
export interface SheetScope {
  /** null = everything (Board, GM). */
  participantIds: string[] | null;
  /** Stages open to the caller because they act there (intake, delivery). */
  openStages: string[];
}

/** A sheet as loaded for a change: `version` guards against a parallel change. */
export interface LoadedSheet {
  sheet: WorkSheet;
  branchId: string;
  version: Date;
}

export interface SheetAuditSpec {
  action: string;
  userId: string;
  changes: Record<string, unknown>;
}

/** What `create` stores: the sheet fields plus its first history entry. */
export interface NewSheet {
  sheet: WorkSheet;
  branchId: string;
}

export abstract class WorksheetsRepository {
  abstract list(scope: SheetScope): Promise<WorkSheet[]>;
  abstract findById(id: string): Promise<LoadedSheet | null>;
  /**
   * Issues the Work No. and inserts the sheet, its works, its history (the entries already in
   * `sheet.history`) and the audit row in ONE transaction.
   */
  abstract create(input: NewSheet, audit: SheetAuditSpec): Promise<WorkSheet>;
  /**
   * Stores `sheet` over the loaded version: columns, the works (replaced when they changed),
   * the NEW history entries (those after `historyFrom`) and the audit row, in one transaction.
   * Throws a conflict when the row changed since `loaded.version`.
   */
  abstract save(
    loaded: LoadedSheet,
    sheet: WorkSheet,
    branchId: string,
    historyFrom: number,
    audit: SheetAuditSpec,
  ): Promise<WorkSheet>;
  /** Appends one history entry (no other change) with its audit row. */
  abstract appendHistory(id: string, entry: HistoryEntry, audit: SheetAuditSpec): Promise<void>;
  /** Sheets a person created, was assigned or acted on (part of the "has history" check). */
  abstract countTouchedBy(userId: string): Promise<number>;
}
