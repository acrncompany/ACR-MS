import { Injectable } from '@nestjs/common';
import { TenantContext } from '../../../core/tenant/tenant-context.js';
import { utcNow } from '../../../core/utils/clock.js';
import { RecordAuditUseCase } from '../../audit/domain/record-audit.use-case.js';
import { FindSessionTenantUseCase } from '../../tenant/domain/resolve-tenant.use-cases.js';
import { ClientContext } from './auth.types.js';
import { RefreshTokens } from './refresh-tokens.js';
import { SessionRepository } from './session.repository.js';

/**
 * Logout works from the refresh cookie, so it still works after the access token expired.
 * Both use cases are idempotent: an unknown, expired or already revoked token does nothing.
 * The tenant is the one owning the cookie's session row; the rest runs under RLS in its context.
 */
@Injectable()
export class CookieSessionScope {
  constructor(
    private readonly refreshTokens: RefreshTokens,
    private readonly sessionTenant: FindSessionTenantUseCase,
    private readonly tenantContext: TenantContext,
  ) {}

  /** Runs `fn(hash)` in the context of the tenant owning the cookie; nothing for an unknown one. */
  async run(rawToken: string | undefined, fn: (hash: string) => Promise<void>): Promise<void> {
    if (!rawToken) return;
    const hash = this.refreshTokens.hash(rawToken);
    const owner = await this.sessionTenant.execute(hash);
    if (!owner) return;
    await this.tenantContext.run(owner.tenantId, () => fn(hash));
  }
}

@Injectable()
export class LogoutUseCase {
  constructor(
    private readonly sessions: SessionRepository,
    private readonly scope: CookieSessionScope,
    private readonly audit: RecordAuditUseCase,
  ) {}

  execute(rawToken: string | undefined, client: ClientContext): Promise<void> {
    return this.scope.run(rawToken, (hash) => this.logout(hash, client));
  }

  private async logout(hash: string, client: ClientContext): Promise<void> {
    const now = utcNow();
    const session = await this.sessions.findByTokenHash(hash);
    if (!session || session.revokedAt) return;

    await this.sessions.revoke(session.id, 'logout', now);
    await this.audit.execute({
      action: 'auth.logout',
      entity: 'session',
      entityId: session.id,
      userId: session.userId,
      ip: client.ip,
    });
  }
}

@Injectable()
export class LogoutAllUseCase {
  constructor(
    private readonly sessions: SessionRepository,
    private readonly scope: CookieSessionScope,
    private readonly audit: RecordAuditUseCase,
  ) {}

  execute(rawToken: string | undefined, client: ClientContext): Promise<void> {
    return this.scope.run(rawToken, (hash) => this.logoutAll(hash, client));
  }

  private async logoutAll(hash: string, client: ClientContext): Promise<void> {
    const now = utcNow();
    const session = await this.sessions.findByTokenHash(hash);
    // Only a live session may end all the others.
    if (!session || session.revokedAt || session.expiresAt <= now) return;

    const revoked = await this.sessions.revokeAllForUser(session.userId, 'logout_all', now);
    await this.audit.execute({
      action: 'auth.logout_all',
      entity: 'user',
      entityId: session.userId,
      userId: session.userId,
      changes: { revokedSessions: revoked },
      ip: client.ip,
    });
  }
}
