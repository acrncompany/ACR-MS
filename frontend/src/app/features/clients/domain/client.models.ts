/** Individual (a person / proprietor) or corporate (company, LLP, firm, trust...). */
export type ClientType = 'individual' | 'corporate';

/** One-line postal address from the parts that are filled in. */
export function clientAddressLine(
  c: Pick<Client, 'landmark' | 'city' | 'district' | 'state' | 'pinCode' | 'country'>,
): string {
  return [c.landmark, c.city, c.district, c.state, c.pinCode, c.country]
    .filter((part) => !!part)
    .join(', ');
}

/** A contact person of the client: director, partner or proprietor. */
export interface Director {
  /** Stable id of the row (a proprietor or partner may have no other identifier). */
  id: string;
  name: string;
  /** Designation of the contact person in the client (Director, Partner, Accountant...). */
  designation: string;
  mobile: string;
  email: string;
}

export interface OrganisationType {
  key: string;
  label: string;
}

/**
 * A law / compliance the client is subject to. Only the selection is stored for now.
 * LATER: each law will carry a recurring due-date schedule (for example GSTR-3B on the 20th of
 * every month), which will generate reminders and work sheets. Keys are kept as the CEO's
 * short forms until he confirms the final list.
 */
export interface ApplicableLaw {
  key: string;
  label: string;
}

/** Data-driven dropdown and checklist values; the backend will serve them from master tables. */
export interface ClientReferenceData {
  organisationTypes: OrganisationType[];
  laws: ApplicableLaw[];
}

export type RecurringFrequency = 'monthly' | 'quarterly';

/** Work of this type is generated automatically for the client once per period. */
export interface RecurringRule {
  workTypeKey: string;
  frequency: RecurringFrequency;
}

/**
 * Portal credential fields. Secrets belong to the CLIENT (not to any work sheet) so recurring
 * sheets never duplicate them. They are never part of `Client`; they are read one at a time
 * through `ClientRepository.revealCredential`, which is permission-checked and audited.
 */
/** Key of one stored secret, e.g. `mca.password` or `mca.director.2.id` (validated by the server). */
export type CredentialKey = string;

/** One login: a user ID (or PAN, GSTIN, ...) and a password, stored as two secrets. */
export interface CredentialLogin {
  title: string;
  idLabel: string;
  idKey: CredentialKey;
  passwordKey: CredentialKey;
  /** When set, the login's heading is user-given and stored (plain text) under this key. */
  titleKey?: CredentialKey;
}

/** A block inside a category (MCA has "Company" and "LLP"). `directors` = the section also lists one login per director, after its own logins. */
export interface CredentialSection {
  title: string | null;
  hint?: string;
  logins: readonly CredentialLogin[];
  directors?: boolean;
  /** The section lets the user add more logins (each with its own heading). */
  extras?: boolean;
}

export interface CredentialCategory {
  key: string;
  title: string;
  fullName: string;
  icon: string;
  sections: readonly CredentialSection[];
}

/** Server limit of numbered director logins (`MAX_DIRECTOR_LOGINS` in the backend). */
export const MAX_DIRECTOR_LOGINS = 20;

/** Server limit of extra "Other" logins (`MAX_OTHER_LOGINS` in the backend). */
export const MAX_OTHER_LOGINS = 20;

/** The n-th extra "Other" login (n starts at 1; the built-in one is `others.*`). */
export function otherLogin(n: number): CredentialLogin {
  return {
    title: `Other login ${n + 1}`,
    idLabel: 'ID',
    idKey: `others.extra.${n}.id`,
    passwordKey: `others.extra.${n}.password`,
    titleKey: `others.extra.${n}.title`,
  };
}

/** Numbers of the extra "Other" logins that already have a stored value. */
export function otherNumbers(keys: readonly CredentialKey[]): number[] {
  const found = new Set<number>();
  for (const key of keys) {
    const m = /^others\.extra\.(\d+)\./.exec(key);
    if (m) found.add(Number(m[1]));
  }
  return [...found].sort((x, y) => x - y);
}

export function directorLogin(n: number): CredentialLogin {
  return {
    title: `Director ${n}`,
    idLabel: 'User ID',
    idKey: `mca.director.${n}.id`,
    passwordKey: `mca.director.${n}.password`,
  };
}

/** User IDs (and the PAN login) are shown in plain text; passwords stay masked (same rule as the backend). */
export function isPlainCredential(key: CredentialKey): boolean {
  return key.endsWith('.id') || key.endsWith('.title') || key === 'incomeTax.pan';
}

/** Director numbers that already have a stored secret (from the client's `credentialsSet`). */
export function directorNumbers(keys: readonly CredentialKey[]): number[] {
  const found = new Set<number>();
  for (const key of keys) {
    const m = /^mca\.director\.(\d+)\./.exec(key);
    if (m) found.add(Number(m[1]));
  }
  return [...found].sort((x, y) => x - y);
}

const login = (
  title: string,
  idKey: CredentialKey,
  passwordKey: CredentialKey,
  idLabel = 'User ID',
): CredentialLogin => ({ title, idLabel, idKey, passwordKey });

/** The portal logins a client can have, in the order the Password Manager shows them. */
export const CREDENTIAL_CATEGORIES: readonly CredentialCategory[] = [
  {
    key: 'mca',
    title: 'MCA',
    fullName: 'Ministry of Corporate Affairs',
    icon: 'business',
    sections: [
      {
        title: 'Company',
        logins: [login('Company MCA login', 'mca.id', 'mca.password')],
        directors: true,
      },
      {
        title: 'LLP',
        logins: [login('Designated partner', 'mca.llp.id', 'mca.llp.password')],
      },
    ],
  },
  {
    key: 'incomeTax',
    title: 'Income Tax',
    fullName: 'Income Tax Department',
    icon: 'account_balance',
    sections: [
      {
        title: null,
        logins: [
          login('PAN login', 'incomeTax.pan', 'incomeTax.password', 'PAN'),
          login('TAN login', 'incomeTax.tan.id', 'incomeTax.tan.password', 'TAN'),
          login('TRACES login', 'incomeTax.traces.id', 'incomeTax.traces.password'),
        ],
      },
    ],
  },
  {
    key: 'gst',
    title: 'GST',
    fullName: 'Goods and Services Tax',
    icon: 'receipt_long',
    sections: [{ title: null, logins: [login('GST login', 'gst.id', 'gst.password')] }],
  },
  {
    key: 'pf',
    title: 'PF',
    fullName: 'Provident Fund',
    icon: 'savings',
    sections: [{ title: null, logins: [login('PF login', 'pfEsi.id', 'pfEsi.password')] }],
  },
  {
    key: 'esi',
    title: 'ESI',
    fullName: "Employees' State Insurance",
    icon: 'health_and_safety',
    sections: [{ title: null, logins: [login('ESI login', 'esi.id', 'esi.password')] }],
  },
  {
    key: 'trademark',
    title: 'Trademark',
    fullName: 'Trademark registry',
    icon: 'verified',
    sections: [
      { title: null, logins: [login('Trademark login', 'trademark.id', 'trademark.password')] },
    ],
  },
  {
    key: 'icegate',
    title: 'ICEGATE',
    fullName: 'Customs e-commerce gateway',
    icon: 'public',
    sections: [{ title: null, logins: [login('ICEGATE login', 'icegate.id', 'icegate.password')] }],
  },
  {
    key: 'others',
    title: 'Others',
    fullName: 'Any other portal',
    icon: 'more_horiz',
    sections: [
      {
        title: null,
        extras: true,
        logins: [
          {
            ...login('Other login', 'others.id', 'others.password', 'ID'),
            titleKey: 'others.title',
          },
        ],
      },
    ],
  },
];

/** Flat list of the fixed (non-director) secrets, used by the new-client form and the audit log. */
export interface CredentialField {
  key: CredentialKey;
  label: string;
  group: string;
}

export const CREDENTIAL_FIELDS: readonly CredentialField[] = CREDENTIAL_CATEGORIES.flatMap((c) =>
  c.sections.flatMap((s) =>
    s.logins.flatMap((l) => [
      { key: l.idKey, label: `${l.title} · ${l.idLabel}`, group: c.title },
      { key: l.passwordKey, label: `${l.title} · Password`, group: c.title },
    ]),
  ),
);

/** Readable name of any key, including numbered director keys, for messages and the access log. */
export function credentialLabel(key: CredentialKey): string {
  const fixed = CREDENTIAL_FIELDS.find((f) => f.key === key);
  if (fixed) return `${fixed.group} ${fixed.label}`;
  const m = /^mca\.director\.(\d+)\.(id|password)$/.exec(key);
  const o = /^others\.extra\.(\d+)\.(id|password|title)$/.exec(key);
  if (o) {
    const what = o[2] === 'id' ? 'ID' : o[2] === 'password' ? 'Password' : 'Heading';
    return `Others � Other login ${Number(o[1]) + 1} � ${what}`;
  }
  if (key === 'others.title') return 'Others � Other login � Heading';
  if (m) return `MCA Director ${m[1]} · ${m[2] === 'id' ? 'User ID' : 'Password'}`;
  return key;
}

export interface CredentialAuditEntry {
  id: string;
  at: string;
  clientId: string;
  key: CredentialKey;
  action: 'revealed' | 'updated' | 'cleared' | 'denied' | 'blocked';
  userId: string;
  userName: string;
  /** The work sheet the secret was opened from, if any. */
  worksheetId: string | null;
}

/** What the form edits. `clientCode` is issued once by the repository and is never input. */
export interface ClientInput {
  clientType: ClientType;
  name: string;
  city: string;
  district: string;
  pinCode: string;
  state: string;
  country: string;
  landmark: string;
  email: string;
  phone: string;
  /** Permanent Account Number, e.g. AABCK4521M. */
  pan: string;
  /** Keys of `ApplicableLaw`. */
  lawKeys: string[];
  services: string[];
  /** Individual only. ISO date (YYYY-MM-DD), UTC. */
  dateOfBirth: string;
  /** Corporate only: key of an `OrganisationType` from the reference data. */
  organisationType: string;
  /** Corporate only: Company Identification Number, LLPIN or Firm Registration Number. */
  cinFrn: string;
  /** Corporate only. ISO date (YYYY-MM-DD), UTC. */
  incorporationDate: string;
  /** Corporate only: 15-character GSTIN; empty when not registered under GST. */
  gstin: string;
  /** Corporate only: directors / partners. */
  directors: Director[];
}

export interface Client extends ClientInput {
  id: string;
  /** CLI-0001... Issued once at creation, never changed, never reused. Not editable. */
  clientCode: string;
  /** Display label of `organisationType` (the backend joins it); empty for an individual. */
  organisationTypeLabel: string;
  /** Deactivated clients stay in history but are not offered for new work sheets. */
  active: boolean;
  /** Once true the client can only be deactivated, never deleted. */
  hasWorksheets: boolean;
  recurring: RecurringRule[];
  /** Which credential fields have a value stored (never the values themselves). */
  credentialsSet: CredentialKey[];
  /** The stored user IDs, in plain text by key. Passwords are never part of it. */
  credentialValues: Record<CredentialKey, string>;
}
