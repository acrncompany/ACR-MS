import { Injectable } from '@nestjs/common';
import { SessionTenant, SignInTenant } from './tenant.entity.js';
import { FIRM_CODE_PATTERN, normalizeFirmCode } from './tenant-defaults.js';
import { TenantRepository } from './tenant.repository.js';

/**
 * ONE domain serves every firm, so the request host says nothing about the tenant. The tenant is
 * known from exactly one of these:
 *   - sign-in: the Firm ID (firmCode) typed on the form (this use case);
 *   - refresh / logout: the refresh cookie's session row (FindSessionTenantUseCase);
 *   - every other authenticated request: the verified access token + its live session row (auth).
 * Never from a body, query or header field.
 */
@Injectable()
export class FindSignInTenantUseCase {
  constructor(private readonly tenants: TenantRepository) {}

  /**
   * Null for an unknown Firm ID (any case); `canSignIn` false for a suspended/cancelled/expired
   * firm.
   */
  execute(firmCode: string): Promise<SignInTenant | null> {
    const code = normalizeFirmCode(firmCode);
    // Same pattern as the firmCode CHECK: anything else cannot exist, so skip the query.
    if (!FIRM_CODE_PATTERN.test(code)) return Promise.resolve(null);
    return this.tenants.findByFirmCode(code);
  }
}

@Injectable()
export class FindSessionTenantUseCase {
  constructor(private readonly tenants: TenantRepository) {}

  /** `refreshTokenHash` = SHA-256 of the refresh cookie. Null when no session has it. */
  execute(refreshTokenHash: string): Promise<SessionTenant | null> {
    return this.tenants.findBySessionTokenHash(refreshTokenHash);
  }
}
