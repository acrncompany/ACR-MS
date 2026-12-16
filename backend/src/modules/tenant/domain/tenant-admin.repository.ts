import type { TenantStatus } from './tenant-status.js';
import type {
  InTransactionHook,
  InviteSummary,
  IssuedInvite,
  ProvisionedTenant,
  ProvisionTenantInput,
  TenantChange,
  TenantDetail,
  TenantListPage,
  TenantListQuery,
  TenantSettingsInput,
  TenantStatusChange,
  TenantLabel,
} from './tenant-admin.types.js';

export interface NewInvite {
  tokenHash: string;
  expiresAt: Date;
  /** Platform user who issued it. */
  createdBy: string | null;
}

/**
 * Tenant administration storage. Each method on ONE tenant runs in that tenant's context
 * (app.tenant_id = the tenant), so row-level security applies exactly as for the tenant's own
 * requests; only the cross-tenant list and the Firm ID check use SECURITY DEFINER functions.
 */
export abstract class TenantAdminRepository {
  /** True when any tenant ever used this Firm ID (deleted ones included). */
  abstract firmCodeTaken(firmCode: string): Promise<boolean>;
  /** Unknown references, as readable problems (country, currency, plan). Empty = all fine. */
  abstract referenceProblems(refs: {
    countryCode?: string;
    currencyCode?: string;
    planId?: string | null;
  }): Promise<string[]>;

  /**
   * Creates the tenant and everything it needs, in ONE transaction: any error rolls back every
   * row. `audit` runs last inside the same transaction.
   */
  abstract provision(
    input: ProvisionTenantInput,
    invite: NewInvite,
    platformUserId: string | null,
    audit: InTransactionHook<ProvisionedTenant>,
  ): Promise<ProvisionedTenant>;

  abstract list(query: TenantListQuery): Promise<TenantListPage>;
  /** Name and Firm ID of the given tenants (any status), across tenants. */
  abstract labels(ids: string[]): Promise<TenantLabel[]>;
  abstract detail(tenantId: string): Promise<TenantDetail | null>;

  /**
   * Null when the tenant does not exist. Throws a ConflictError CODE_PREFIX_LOCKED when the
   * employee code prefix changes after a people code was issued. Optimistic lock: throws a ConflictError STALE_TENANT
   * (nothing written) when the tenant's version is no longer `expectedVersion`; bumps it otherwise.
   */
  abstract update(
    tenantId: string,
    expectedVersion: number,
    input: TenantSettingsInput,
    audit: InTransactionHook<TenantChange>,
  ): Promise<TenantChange | null>;

  /**
   * Sets the status; when the new status blocks sign-in, revokes every session of the tenant in
   * the same transaction. Null when the tenant does not exist.
   */
  abstract setStatus(
    tenantId: string,
    to: TenantStatus,
    allowedFrom: readonly TenantStatus[],
    reason: string,
    audit: InTransactionHook<TenantStatusChange>,
  ): Promise<TenantStatusChange | null>;

  /**
   * Revokes the owner's open invites and issues a new one. Null when the tenant does not exist.
   * Throws a ConflictError when the owner already chose a password.
   */
  abstract reissueOwnerInvite(
    tenantId: string,
    invite: NewInvite,
    audit: InTransactionHook<IssuedInvite>,
  ): Promise<IssuedInvite | null>;

  /**
   * Finds the invite's tenant from the token hash (no tenant context needed). The invite only
   * when it is open (unused, unrevoked, unexpired).
   */
  abstract findOpenInvite(tokenHash: string, now: Date): Promise<InviteSummary | null>;

  /**
   * Finds the invite's tenant from the token hash. Uses the invite once and sets the owner's password, with a tenant
   * audit row, in one transaction. False when the invite is not open any more.
   */
  abstract redeemInvite(
    tokenHash: string,
    passwordHash: string,
    now: Date,
    ip: string | null,
  ): Promise<boolean>;
}
