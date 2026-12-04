export type ClientTypeValue = 'individual' | 'corporate';

export interface DirectorRecord {
  id: string;
  name: string;
  designation: string | null;
  mobile: string | null;
  email: string | null;
}

/** A client as the API returns it. Portal credentials are NEVER part of it. */
export interface ClientRecord {
  id: string;
  /** CLI-0001... Permanent, issued once, never reused. */
  clientCode: string;
  branchId: string;
  clientType: ClientTypeValue;
  name: string;
  city: string | null;
  district: string | null;
  pinCode: string | null;
  state: string | null;
  country: string | null;
  landmark: string | null;
  email: string | null;
  phone: string | null;
  pan: string;
  /** Individual only: ISO date YYYY-MM-DD. */
  dateOfBirth: string | null;
  /** Corporate only (null for an individual): key of the organisation type, e.g. "pvt-co". */
  organisationType: string | null;
  organisationTypeLabel: string | null;
  cinFrn: string | null;
  /** ISO date YYYY-MM-DD. */
  incorporationDate: string | null;
  gstin: string | null;
  active: boolean;
  /** Always empty for an individual. */
  directors: DirectorRecord[];
  lawKeys: string[];
}

export interface ClientDetail extends ClientRecord {
  /** Which credential fields hold a value (never the values). */
  credentialsSet: string[];
  /** The stored user IDs (plain text, by field). Passwords are never part of it. */
  credentialValues: Record<string, string>;
}

interface ClientWriteBase {
  name: string;
  city: string | null;
  district: string | null;
  pinCode: string | null;
  state: string | null;
  country: string | null;
  landmark: string | null;
  email: string | null;
  phone: string | null;
  pan: string;
  lawKeys: string[];
}

export interface IndividualClientWrite extends ClientWriteBase {
  clientType: 'individual';
  dateOfBirth: string | null;
}

export interface CorporateClientWrite extends ClientWriteBase {
  clientType: 'corporate';
  organisationType: string;
  cinFrn: string | null;
  incorporationDate: string | null;
  gstin: string | null;
  directors: Omit<DirectorRecord, 'id'>[];
}

export type ClientWrite = IndividualClientWrite | CorporateClientWrite;

export interface ClientQuery {
  q: string | null;
  active: boolean | null;
  clientType: ClientTypeValue | null;
  /** null = every branch the tenant has. */
  branchIds: string[] | null;
  page: number;
  pageSize: number;
}

export interface ClientPage {
  items: ClientRecord[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ReferenceData {
  organisationTypes: { key: string; label: string }[];
  laws: { key: string; label: string }[];
}

export interface ClientAuditSpec {
  action: string;
  userId: string;
  changes: Record<string, unknown>;
}
