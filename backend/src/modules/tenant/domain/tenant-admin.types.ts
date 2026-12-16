import type { TenantTransaction } from '../../../core/database/prisma.service.js';
import type { TenantStatus } from './tenant-status.js';

/**
 * Tenant administration (the platform app). The platform module calls these use cases; the tenant
 * module owns every write to tenant tables. Each write takes an `audit` hook that the caller uses
 * to write its own (platform) audit row INSIDE the same transaction.
 */
export type InTransactionHook<T> = (tx: TenantTransaction, facts: T) => Promise<void>;

/** Tightening of the platform password policy for this tenant. Stored; enforcement comes later. */
export interface TenantPasswordRules {
  minLength?: number;
}

/** Settings the platform can edit after creation (Firm ID, country and currency are fixed). */
export interface TenantSettingsInput {
  name: string;
  /**
   * Prefix of the people code series (employees and articles), e.g. ACR -> ACR-0001. Editable
   * only while the tenant has issued no people code.
   */
  employeeCodePrefix: string;
  legalName: string;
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
  trialEndsAt: Date | null;
  billingName: string | null;
  billingEmail: string | null;
  billingPhone: string | null;
  maxUsers: number | null;
  maxBranches: number | null;
  maxStorageMb: number | null;
  enabledModules: string[];
  passwordRules: TenantPasswordRules;
  primaryColor: string | null;
  /** tenant_settings: null = no idle logout. */
  idleTimeoutMinutes: number | null;
  /** tenant_settings: BCP 47, e.g. en-IN. */
  defaultLocale: string;
}

export interface ProvisionTenantInput extends TenantSettingsInput {
  /** The Firm ID typed at sign-in: A-Z/0-9, 3-12 characters, unique, never changed. */
  firmCode: string;
  /** A new tenant starts as TRIAL (needs trialEndsAt) or ACTIVE. */
  status: Extract<TenantStatus, 'TRIAL' | 'ACTIVE'>;
  countryCode: string;
  currencyCode: string;
  /** null = the built-in default (clients: CLI-). */
  codePrefixes: { client: string | null };
  branch: {
    code: string;
    name: string;
    addressLine1: string | null;
    addressLine2: string | null;
    postalCode: string | null;
  };
  /** The owner signs in with `username`; the email is optional contact data. */
  owner: { name: string; username: string; email: string | null; phone: string | null };
}

/** What a successful provisioning created. */
export interface ProvisionedTenant {
  tenantId: string;
  firmCode: string;
  ownerUserId: string;
  ownerUsername: string;
  branchId: string;
  inviteId: string;
}

export interface TenantListQuery {
  search: string | null;
  status: TenantStatus | null;
  page: number;
  pageSize: number;
}

/** A tenant's name and Firm ID, for lists that refer to tenants (the platform audit log). */
export interface TenantLabel {
  id: string;
  name: string;
  firmCode: string;
}

export interface TenantListRow {
  id: string;
  name: string;
  legalName: string;
  firmCode: string;
  status: TenantStatus;
  planId: string | null;
  planCode: string | null;
  planName: string | null;
  createdAt: Date;
  userCount: number;
}

export interface TenantListPage {
  rows: TenantListRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface TenantInviteState {
  id: string;
  email: string | null;
  createdAt: Date;
  expiresAt: Date;
  usedAt: Date | null;
  revokedAt: Date | null;
}

export interface TenantDetail extends TenantSettingsInput {
  id: string;
  firmCode: string;
  status: TenantStatus;
  /** True once a people code was issued: employeeCodePrefix can no longer change. */
  employeeCodePrefixLocked: boolean;
  /** Optimistic lock: send it back with a settings change. */
  version: number;
  countryCode: string;
  currencyCode: string;
  createdAt: Date;
  updatedAt: Date;
  plan: { id: string; code: string; name: string } | null;
  counts: { users: number; branches: number };
  owner: {
    id: string;
    name: string;
    username: string;
    email: string | null;
    /** False until the owner accepted the invite and chose a password. */
    hasPassword: boolean;
  } | null;
  latestInvite: TenantInviteState | null;
}

/** A tenant's settings before and after a change, for the caller's audit row. */
export interface TenantChange {
  tenantId: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

export interface TenantStatusChange {
  tenantId: string;
  from: TenantStatus;
  to: TenantStatus;
  revokedSessions: number;
}

export interface IssuedInvite {
  inviteId: string;
  tenantId: string;
  userId: string;
  email: string | null;
  revokedInvites: number;
}

/** A freshly issued invite link. The raw token exists only in this value (never stored). */
export interface InviteLink {
  url: string;
  expiresAt: Date;
}

/** What the accept-invite page shows before the owner sets a password. */
export interface InviteSummary {
  email: string | null;
  name: string;
  tenantName: string;
  /** The Firm ID the owner types on the sign-in form. */
  firmCode: string;
  /** The username the owner signs in with. */
  username: string;
  expiresAt: Date;
}
