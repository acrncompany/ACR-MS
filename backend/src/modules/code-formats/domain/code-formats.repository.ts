import type { CodeKind } from '../../../core/codes/code-sequence.js';

export interface KindFormatState {
  /** The format in force (saved or default). */
  prefix: string;
  digits: number;
  custom: boolean;
  defaultPrefix: string;
  defaultDigits: number;
  /** The code the next create will most likely get (reserves nothing). */
  nextCode: string;
}

export interface CodeFormatAudit {
  action: string;
  userId: string;
}

export abstract class CodeFormatsRepository {
  abstract states(): Promise<Record<CodeKind, KindFormatState>>;
  /**
   * Saves the tenant's format of `kind` and writes the audit row in the same transaction. Refuses
   * (ValidationError) a prefix another kind already uses.
   */
  abstract save(
    kind: CodeKind,
    prefix: string,
    digits: number,
    audit: CodeFormatAudit,
  ): Promise<KindFormatState>;
  /** Back to the built-in default (deletes the saved format); audited in the same transaction. */
  abstract reset(kind: CodeKind, audit: CodeFormatAudit): Promise<KindFormatState>;
}
