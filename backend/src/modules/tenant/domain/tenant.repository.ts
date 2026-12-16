import { SessionPolicy, SessionTenant, SignInTenant, TenantProfile } from './tenant.entity.js';

export abstract class TenantRepository {
  /**
   * The tenant behind a Firm ID (firmCode, upper case), not deleted, with whether it may sign in (see
   * `canSignIn`). No tenant context needed. Null when no such firm exists.
   */
  abstract findByFirmCode(firmCode: string): Promise<SignInTenant | null>;
  /**
   * The tenant that owns a refresh-token hash (no tenant context needed); its status is then read
   * under RLS in that tenant's context. Null when no session has this hash.
   */
  abstract findBySessionTokenHash(hash: string): Promise<SessionTenant | null>;
  /** The current tenant's profile (current tenant context). */
  abstract findCurrentProfile(): Promise<TenantProfile | null>;
  /** The current tenant's session limits (defaults apply when no settings row exists). */
  abstract findCurrentSessionPolicy(): Promise<SessionPolicy>;
}
