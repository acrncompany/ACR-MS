/** One permanent code format (Settings > Format Config). */
export interface CodeFormatEntry {
  key: string;
  entity: string;
  usedIn: string;
  /** True when the tenant changed the default. */
  custom: boolean;
  /** The format in force, e.g. "EMP-0001". */
  pattern: string;
  prefix: string | null;
  digits: number | null;
  defaultPrefix: string | null;
  defaultDigits: number | null;
  /** Preview of the code the next record will get. */
  nextCode: string | null;
}

/** Only prefix and digits: the number is the server's counter. */
export interface CodeFormatInput {
  prefix: string;
  digits: number;
}

export const MAX_PREFIX_LENGTH = 10;
export const MIN_DIGITS = 1;
export const MAX_DIGITS = 8;
