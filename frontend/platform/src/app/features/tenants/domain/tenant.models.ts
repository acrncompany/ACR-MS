export type TenantStatus = 'TRIAL' | 'ACTIVE' | 'SUSPENDED' | 'CANCELLED';
export type TenantStatusAction = 'suspend' | 'reactivate' | 'cancel';

export interface TenantListRow {
  id: string;
  name: string;
  legalName: string;
  firmCode: string;
  status: TenantStatus;
  planId: string | null;
  planCode: string | null;
  planName: string | null;
  createdAt: string;
  userCount: number;
}

export interface TenantListPage {
  rows: TenantListRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface TenantListQuery {
  search: string;
  status: TenantStatus | null;
  page: number;
  pageSize: number;
}

/** Settings the platform edits (create and update). */
export interface TenantSettings {
  name: string;
  legalName: string;
  employeeCodePrefix: string;
  timeZone: string;
  dateFormat: string;
  fyStartMonth: number;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  pan: string | null;
  gstin: string | null;
  planId: string | null;
  /** ISO date-time (UTC) or null. */
  trialEndsAt: string | null;
  billingName: string | null;
  billingEmail: string | null;
  billingPhone: string | null;
  maxUsers: number | null;
  maxBranches: number | null;
  maxStorageMb: number | null;
  enabledModules: string[];
  passwordRules: { minLength?: number };
  primaryColor: string | null;
  idleTimeoutMinutes: number | null;
  defaultLocale: string;
}

export interface CreateTenantInput extends TenantSettings {
  firmCode: string;
  status: 'TRIAL' | 'ACTIVE';
  countryCode: string;
  currencyCode: string;
  codePrefixes: { client: string | null };
  branch: {
    code: string;
    name: string;
    addressLine1: string | null;
    addressLine2: string | null;
    postalCode: string | null;
  };
  owner: { name: string; username: string; email: string | null; phone: string | null };
}

export interface InviteLink {
  url: string;
  expiresAt: string;
}

export interface CreatedTenant {
  tenantId: string;
  firmCode: string;
  ownerUserId: string;
  ownerUsername: string;
  invite: InviteLink;
}

export interface TenantInviteState {
  id: string;
  email: string | null;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  revokedAt: string | null;
}

export interface TenantDetail extends TenantSettings {
  id: string;
  firmCode: string;
  status: TenantStatus;
  employeeCodePrefixLocked: boolean;
  /** Optimistic lock: sent back with a settings change. */
  version: number;
  countryCode: string;
  currencyCode: string;
  createdAt: string;
  updatedAt: string;
  plan: { id: string; code: string; name: string } | null;
  counts: { users: number; branches: number };
  owner: {
    id: string;
    name: string;
    username: string;
    email: string | null;
    hasPassword: boolean;
  } | null;
  latestInvite: TenantInviteState | null;
}

export interface TenantStatusChange {
  tenantId: string;
  from: TenantStatus;
  to: TenantStatus;
  revokedSessions: number;
}

export interface PlatformReferenceData {
  countries: { isoCode: string; name: string; currencyCode: string; defaultTimezone: string }[];
  currencies: { code: string; name: string; symbol: string }[];
  plans: { id: string; code: string; name: string }[];
  modules: string[];
  dateFormats: string[];
  timeZones: string[];
}

/** One row of a platform audit list. */
export interface PlatformAuditRow {
  id: string;
  at: string;
  action: string;
  actor: { id: string; name: string; email: string } | null;
  targetType: string;
  targetId: string | null;
  reason: string | null;
  ip: string | null;
  before: unknown;
  after: unknown;
}

export interface AuditPage<T> {
  rows: T[];
  total: number;
  page: number;
  pageSize: number;
}

export const STATUS_LABEL: Record<TenantStatus, string> = {
  TRIAL: 'Trial',
  ACTIVE: 'Active',
  SUSPENDED: 'Suspended',
  CANCELLED: 'Cancelled',
};
