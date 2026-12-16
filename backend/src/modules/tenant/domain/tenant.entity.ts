export interface TenantEntity {
  id: string;
  name: string;
  /** The Firm ID typed at sign-in (upper case). */
  firmCode: string;
}

/** Tenant details shown to a signed-in user, plus its session policy. */
export interface TenantProfile extends TenantEntity {
  status: 'TRIAL' | 'ACTIVE' | 'SUSPENDED' | 'CANCELLED';
  branding: Record<string, unknown>;
  defaultLocale: string;
}

/** Session limits from tenant_settings. */
export interface SessionPolicy {
  /** Sliding lifetime of a refresh token. */
  refreshTokenDays: number;
  /** Hard cap on a session, never extended. */
  sessionMaxDays: number;
  /** null = no idle logout. */
  idleTimeoutMinutes: number | null;
}

/** The firm behind a Firm ID at sign-in, and whether its users may sign in now. */
export interface SignInTenant extends TenantEntity {
  canSignIn: boolean;
}

/** The tenant that owns a refresh token, and whether its users may still use their sessions. */
export interface SessionTenant {
  tenantId: string;
  canSignIn: boolean;
}
