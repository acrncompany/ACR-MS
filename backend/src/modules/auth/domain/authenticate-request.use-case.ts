import { Injectable } from '@nestjs/common';
import { UnauthorizedError } from '../../../core/errors/app-error.js';
import { utcNow } from '../../../core/utils/clock.js';
import { AUTH_REQUIRED, AuthIdentity } from './auth.types.js';
import { SessionRepository } from './session.repository.js';
import { TokenIssuer } from './token-issuer.js';

/**
 * Turns a bearer token into a trusted identity. The token must be valid and name the tenant the
 * request runs in (set from this same token by TenantFromTokenMiddleware), and its session must
 * still be live IN THAT TENANT (the lookup runs under RLS) with an ACTIVE user and a tenant that
 * may sign in, so logout, a disabled user or a suspended tenant take effect immediately instead
 * of after the access token expires. The tenant id is trusted only when token and row agree.
 */
@Injectable()
export class AuthenticateRequestUseCase {
  constructor(
    private readonly tokens: TokenIssuer,
    private readonly sessions: SessionRepository,
  ) {}

  async execute(token: string, contextTenantId: string): Promise<AuthIdentity> {
    const identity = await this.tokens.verify(token);
    if (!identity || identity.tenantId !== contextTenantId) {
      throw new UnauthorizedError(AUTH_REQUIRED);
    }
    const usable = await this.sessions.findUsable(identity.sessionId, identity.userId, utcNow());
    if (!usable) throw new UnauthorizedError(AUTH_REQUIRED);
    return { ...identity, mustChangePassword: usable.mustChangePassword };
  }
}
