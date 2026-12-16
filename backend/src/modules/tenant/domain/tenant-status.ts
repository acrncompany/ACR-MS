export const TENANT_STATUSES = ['TRIAL', 'ACTIVE', 'SUSPENDED', 'CANCELLED'] as const;
export type TenantStatus = (typeof TENANT_STATUSES)[number];

/**
 * Whether a tenant's users may sign in and keep using their sessions: ACTIVE, or TRIAL until
 * `trialEndsAt`. SUSPENDED and CANCELLED tenants are blocked; their data is kept. The per-request
 * session check (auth `findUsable`) applies the same rule in its query.
 */
export function canSignIn(status: string, trialEndsAt: Date | null, now: Date): boolean {
  if (status === 'ACTIVE') return true;
  return status === 'TRIAL' && trialEndsAt !== null && trialEndsAt > now;
}
