/**
 * The portal credential fields a client can hold. One set per client, shared by every work sheet
 * of that client. An allow-list: any other key is refused.
 *
 * Existing keys keep their meaning so stored data stays valid:
 *   mca.id / mca.password            = MCA company login
 *   incomeTax.pan / .password        = Income Tax PAN login
 *   pfEsi.id / .password             = PF login
 * Directors are numbered: mca.director.<1..MAX_DIRECTOR_LOGINS>.id | .password
 * "Others" can hold more logins: others.extra.<1..MAX_OTHER_LOGINS>.id | .password, and each
 * other login has a user-given heading: others.title / others.extra.<n>.title (plain text).
 */
export const MAX_DIRECTOR_LOGINS = 20;
export const MAX_OTHER_LOGINS = 20;

export const STATIC_CREDENTIAL_FIELDS = [
  'mca.id',
  'mca.password',
  'mca.llp.id',
  'mca.llp.password',
  'incomeTax.pan',
  'incomeTax.password',
  'incomeTax.tan.id',
  'incomeTax.tan.password',
  'incomeTax.traces.id',
  'incomeTax.traces.password',
  'gst.id',
  'gst.password',
  'pfEsi.id',
  'pfEsi.password',
  'esi.id',
  'esi.password',
  'trademark.id',
  'trademark.password',
  'icegate.id',
  'icegate.password',
  'others.id',
  'others.password',
  'others.title',
] as const;

const STATIC_SET: ReadonlySet<string> = new Set(STATIC_CREDENTIAL_FIELDS);
const DIRECTOR_FIELD = /^mca\.director\.([1-9]\d?)\.(id|password)$/;
const OTHER_FIELD = /^others\.extra\.([1-9]\d?)\.(id|password|title)$/;

export type CredentialField = string;

export function isCredentialField(key: string): key is CredentialField {
  if (STATIC_SET.has(key)) return true;
  const m = DIRECTOR_FIELD.exec(key);
  if (m !== null && Number(m[1]) <= MAX_DIRECTOR_LOGINS) return true;
  const o = OTHER_FIELD.exec(key);
  return o !== null && Number(o[1]) <= MAX_OTHER_LOGINS;
}

/**
 * User IDs, the PAN login and the login headings (`.title`) are not secrets: stored in plain text and shown to anyone who can
 * view the client. Passwords stay encrypted and are readable only through the reveal endpoint.
 */
export function isPlainCredentialField(field: string): boolean {
  return field.endsWith('.id') || field.endsWith('.title') || field === 'incomeTax.pan';
}

export const CREDENTIAL_VALUE_MAX_LENGTH = 200;

/** Audit actions of the credential lifecycle (never contain the value). */
export const CREDENTIAL_AUDIT = {
  update: 'client.credential.update',
  clear: 'client.credential.clear',
  reveal: 'client.credential.reveal',
  denied: 'client.credential.reveal.denied',
  blocked: 'client.credential.reveal.blocked',
} as const;
