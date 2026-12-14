import { Injectable } from '@nestjs/common';
import { CODE_KINDS, type CodeKind } from '../../../core/codes/code-sequence.js';
import { ValidationError } from '../../../core/errors/app-error.js';
import type { Actor } from '../../access/domain/actor.js';
import { CodeFormatsRepository, KindFormatState } from './code-formats.repository.js';

export interface CodeFormatEntry {
  /** Stable key (the `CodeKind` for sequence codes). */
  key: string;
  /** What gets the code. */
  entity: string;
  /** Where it is used in the app. */
  usedIn: string;
  /** True when the tenant changed the default. */
  custom: boolean;
  /** The format in force, e.g. "EMP-0001". */
  pattern: string;
  prefix: string | null;
  digits: number | null;
  defaultPrefix: string | null;
  defaultDigits: number | null;
  /** The code the next record will most likely get (preview only). */
  nextCode: string | null;
}

const SEQUENCE_ENTITIES: ReadonlyArray<{ kind: CodeKind; entity: string; usedIn: string }> = [
  { kind: 'employee', entity: 'Staff (login accounts)', usedIn: 'Admin > Users' },
  { kind: 'client', entity: 'Clients', usedIn: 'Clients, Work Sheets' },
  { kind: 'organisationType', entity: 'Organisation types', usedIn: 'Masters > Organisations' },
  { kind: 'work', entity: 'Works (laws and compliances)', usedIn: 'Masters > Works' },
  { kind: 'hrDepartment', entity: 'HR departments', usedIn: 'People > Departments' },
  { kind: 'hrDesignation', entity: 'HR designations', usedIn: 'People > Designations' },
  {
    kind: 'hrPerson',
    entity: 'HR employees and articles (one series)',
    usedIn: 'People > Employees, Articles',
  },
  { kind: 'worksheet', entity: 'Work sheets (Work No.)', usedIn: 'Work Sheets' },
  { kind: 'agent', entity: 'Agents (work referrers)', usedIn: 'Masters > Agents' },
];

const example = (prefix: string, digits: number): string =>
  `${prefix}${'0'.repeat(Math.max(digits - 1, 0))}1`;

@Injectable()
export class ListCodeFormatsUseCase {
  constructor(private readonly formats: CodeFormatsRepository) {}

  async execute(): Promise<CodeFormatEntry[]> {
    const states = await this.formats.states();
    const sequences = SEQUENCE_ENTITIES.map<CodeFormatEntry>(({ kind, entity, usedIn }) =>
      toEntry(kind, entity, usedIn, states[kind]),
    );
    return sequences;
  }
}

function toEntry(
  kind: CodeKind,
  entity: string,
  usedIn: string,
  s: KindFormatState,
): CodeFormatEntry {
  return {
    key: kind,
    entity,
    usedIn,
    custom: s.custom,
    pattern: example(s.prefix, s.digits),
    prefix: s.prefix,
    digits: s.digits,
    defaultPrefix: s.defaultPrefix,
    defaultDigits: s.defaultDigits,
    nextCode: s.nextCode,
  };
}

function assertKind(kind: string): CodeKind {
  if (!(CODE_KINDS as readonly string[]).includes(kind)) {
    throw new ValidationError('Unknown code format', 'VALIDATION_ERROR');
  }
  return kind as CodeKind;
}

@Injectable()
export class SaveCodeFormatUseCase {
  constructor(private readonly formats: CodeFormatsRepository) {}

  async execute(
    actor: Actor,
    key: string,
    input: { prefix: string; digits: number },
  ): Promise<KindFormatState> {
    const kind = assertKind(key);
    // Only HR people may leave the prefix empty (= the tenant's own prefix, e.g. "ACR-").
    if (!input.prefix && kind !== 'hrPerson') {
      throw new ValidationError('The prefix cannot be empty', 'VALIDATION_ERROR');
    }
    return this.formats.save(kind, input.prefix, input.digits, {
      action: 'code_format.update',
      userId: actor.userId,
    });
  }
}

@Injectable()
export class ResetCodeFormatUseCase {
  constructor(private readonly formats: CodeFormatsRepository) {}

  execute(actor: Actor, key: string): Promise<KindFormatState> {
    return this.formats.reset(assertKind(key), {
      action: 'code_format.reset',
      userId: actor.userId,
    });
  }
}
