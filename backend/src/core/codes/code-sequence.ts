import type { TenantTransaction } from '../database/prisma.service.js';

/**
 * Permanent codes for people and clients: prefix + zero-padded number. The DEFAULT format lives
 * here; a tenant can change prefix and digits in Settings > Format Config (table `code_formats`).
 * A change only affects codes issued afterwards: codes already issued never change.
 *
 * A code says NOTHING about department, position or level (no "FIN-TM-01"), is unique per tenant,
 * is issued once at creation, never changes and is never reused, even after a deactivation or a
 * delete of a row created by mistake.
 */
export type CodeKind =
  | 'client'
  | 'organisationType'
  | 'work'
  | 'hrDepartment'
  | 'hrDesignation'
  | 'hrPerson'
  | 'worksheet'
  | 'agent';

export const CODE_KINDS = [
  'client',
  'organisationType',
  'work',
  'hrDepartment',
  'hrDesignation',
  'hrPerson',
  'worksheet',
  'agent',
] as const satisfies readonly CodeKind[];

/** The built-in defaults. A tenant may override prefix and digits (table `code_formats`). */
export const CODE_FORMATS: Readonly<Record<CodeKind, { prefix: string; pad: number }>> = {
  client: { prefix: 'CLI-', pad: 4 },
  organisationType: { prefix: 'ORG-', pad: 4 },
  work: { prefix: 'WRK-', pad: 4 },
  // HR directory (HR > Employees): independent of the staff accounts above, so its own series.
  hrDepartment: { prefix: 'DEP-', pad: 4 },
  hrDesignation: { prefix: 'DSG-', pad: 4 },
  // People > Employees and Articles share ONE series, e.g. ACR-0001. The prefix is the tenant's
  // own setting (tenants.employeeCodePrefix, chosen when the tenant is created), never branch,
  // department or type: a transfer between branches does not change a code. A login (users) has
  // no code of its own: it uses its linked employee's code. See `tenantCodePrefix`.
  hrPerson: { prefix: '', pad: 4 },
  // Work No. of the work sheets (issued by the backend once work sheets are stored there).
  worksheet: { prefix: 'WS-', pad: 4 },
  // Agents master (who refers work to the company).
  agent: { prefix: 'AGT-', pad: 4 },
};

export interface ResolvedCodeFormat {
  prefix: string;
  pad: number;
  /** True when the tenant saved its own format. */
  custom: boolean;
}

export function formatCode(sequence: number, format: { prefix: string; pad: number }): string {
  return `${format.prefix}${String(sequence).padStart(format.pad, '0')}`;
}

/**
 * The tenant's People code prefix, e.g. "ACR-" (tenants.employeeCodePrefix + "-"). Its own
 * setting, NOT derived from the firm code. Row-level security limits the lookup to the current
 * tenant.
 */
export async function tenantCodePrefix(tx: TenantTransaction): Promise<string> {
  const rows = await tx.$queryRaw<
    { prefix: string }[]
  >`SELECT "employeeCodePrefix" AS prefix FROM tenants WHERE id = app_current_tenant()`;
  const prefix = rows[0]?.prefix;
  if (!prefix) throw new Error('Could not resolve the tenant code prefix');
  return `${prefix}-`;
}

/** The built-in default format of `kind` (HR people: the tenant's own prefix). */
export async function defaultCodeFormat(
  tx: TenantTransaction,
  kind: CodeKind,
): Promise<{ prefix: string; pad: number }> {
  const { prefix, pad } = CODE_FORMATS[kind];
  return { prefix: kind === 'hrPerson' ? await tenantCodePrefix(tx) : prefix, pad };
}

/**
 * The format in force for `kind`: the tenant's saved one, else the default. Row-level security
 * limits `code_formats` to the current tenant. An empty saved prefix on HR people means "the
 * tenant's own prefix".
 */
export async function resolveCodeFormat(
  tx: TenantTransaction,
  kind: CodeKind,
): Promise<ResolvedCodeFormat> {
  const rows = await tx.$queryRaw<
    { prefix: string; digits: number }[]
  >`SELECT prefix, digits FROM code_formats WHERE kind = ${kind}`;
  const saved = rows[0];
  const base = await defaultCodeFormat(tx, kind);
  if (!saved) return { ...base, custom: false };
  return {
    prefix: saved.prefix === '' && kind === 'hrPerson' ? base.prefix : saved.prefix,
    pad: saved.digits,
    custom: true,
  };
}

/**
 * Issues the next code of `kind` for the current tenant. MUST run inside the transaction that
 * inserts the row: `next_code_value()` is one atomic upsert-and-increment on `code_sequences`
 * (row lock), never "count + 1", so parallel creates get different numbers and a number that was
 * issued is never handed out again. Unique (tenantId, code) constraints are NOT partial, so a
 * code also stays reserved after a soft delete. The counter never resets when the format changes.
 */
export async function issueCode(tx: TenantTransaction, kind: CodeKind): Promise<string> {
  const rows = await tx.$queryRaw<{ value: number }[]>`SELECT next_code_value(${kind}) AS value`;
  const value = rows[0]?.value;
  if (typeof value !== 'number') throw new Error('Could not issue a code');
  return formatCode(value, await resolveCodeFormat(tx, kind));
}

/**
 * The code the NEXT create will most likely get, for showing it in an "add" form. Read-only: it
 * reserves nothing and does not change the counter, so it is only a preview (another create may take
 * it first). The real code is always the one `issueCode` returns inside the creating transaction.
 */
export async function peekNextCode(tx: TenantTransaction, kind: CodeKind): Promise<string> {
  // Row-level security limits this to the current tenant's counter.
  const rows = await tx.$queryRaw<
    { value: number }[]
  >`SELECT "lastValue" AS value FROM code_sequences WHERE kind = ${kind}`;
  return formatCode((rows[0]?.value ?? 0) + 1, await resolveCodeFormat(tx, kind));
}
