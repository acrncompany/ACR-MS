import { Injectable } from '@nestjs/common';
import { AppConfig } from '../../../core/config/app-config.js';
import { UnauthorizedError, ValidationError } from '../../../core/errors/app-error.js';
import { utcNow } from '../../../core/utils/clock.js';
import { AUTH_REQUIRED } from '../../auth/domain/auth.types.js';
import { PasswordHasher } from '../../auth/domain/password-hasher.js';
import { assertStrongPassword } from '../../auth/domain/password-policy.js';
import { RefreshTokens } from '../../auth/domain/refresh-tokens.js';
import {
  PlatformAuditRepository,
  PlatformAuthResult,
  PlatformClient,
  PlatformIdentity,
  PlatformSessionEntity,
  PlatformSessionRepository,
  PlatformTokenIssuer,
  PlatformUserRepository,
} from './platform.contracts.js';

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

export interface PlatformLoginResult extends PlatformAuthResult {
  user: { id: string; name: string; email: string; mustChangePassword: boolean };
}

/**
 * Platform (super admin) sign-in. Same rules as tenant sign-in: one generic "Invalid credentials"
 * for every failure, a hash check always runs (decoy for unknown emails), lockout after
 * LOGIN_MAX_FAILURES, a short access token and a rotated refresh token. Every attempt is audited
 * in platform_audit_logs.
 */
@Injectable()
export class PlatformLoginUseCase {
  private decoyHash?: Promise<string>;

  constructor(
    private readonly users: PlatformUserRepository,
    private readonly sessions: PlatformSessionRepository,
    private readonly audit: PlatformAuditRepository,
    private readonly hasher: PasswordHasher,
    private readonly tokens: PlatformTokenIssuer,
    private readonly refreshTokens: RefreshTokens,
    private readonly config: AppConfig,
  ) {}

  async execute(input: {
    email: string;
    password: string;
    client: PlatformClient;
  }): Promise<PlatformLoginResult> {
    const email = input.email.trim().toLowerCase();
    const user = await this.users.findByEmail(email);
    const matches = await this.hasher.verify(
      input.password,
      user ? user.passwordHash : await this.getDecoyHash(),
    );
    const now = utcNow();
    const failure = (reason: string, actorId: string | null, extra: Record<string, unknown> = {}) =>
      this.audit.record({
        actorId,
        action: 'platform.auth.login.failure',
        targetType: 'platform_user',
        targetId: actorId,
        ip: input.client.ip,
        userAgent: input.client.userAgent,
        after: { reason, ...extra },
      });

    if (!user) {
      await failure('unknown_email', null, { email: email.slice(0, 254) });
      throw new UnauthorizedError();
    }
    if (user.lockedUntil && user.lockedUntil > now) {
      await failure('locked', user.id);
      throw new UnauthorizedError();
    }
    if (!matches) {
      const lockUntil = new Date(now.getTime() + this.config.get('LOGIN_LOCK_MINUTES') * MINUTE_MS);
      const result = await this.users.recordFailure(
        user.id,
        this.config.get('LOGIN_MAX_FAILURES'),
        lockUntil,
      );
      await failure('wrong_password', user.id, { failedLogins: result.failedLogins });
      if (result.lockedNow) {
        await this.audit.record({
          actorId: user.id,
          action: 'platform.auth.login.lockout',
          targetType: 'platform_user',
          targetId: user.id,
          ip: input.client.ip,
          userAgent: input.client.userAgent,
          after: { lockedUntil: lockUntil.toISOString() },
        });
      }
      throw new UnauthorizedError();
    }
    if (!user.isActive) {
      await failure('inactive', user.id);
      throw new UnauthorizedError();
    }

    const absoluteExpiresAt = new Date(
      now.getTime() + this.config.get('PLATFORM_SESSION_MAX_DAYS') * DAY_MS,
    );
    const expiresAt = new Date(
      Math.min(
        now.getTime() + this.config.get('PLATFORM_REFRESH_TOKEN_DAYS') * DAY_MS,
        absoluteExpiresAt.getTime(),
      ),
    );
    const refresh = this.refreshTokens.generate();
    const session = await this.sessions.create({
      userId: user.id,
      refreshTokenHash: refresh.hash,
      userAgent: input.client.userAgent,
      ip: input.client.ip,
      expiresAt,
      absoluteExpiresAt,
      lastUsedAt: now,
    });
    await this.users.recordSuccess(user.id, now);
    const accessToken = await this.tokens.issue({ userId: user.id, sessionId: session.id });
    await this.audit.record({
      actorId: user.id,
      action: 'platform.auth.login.success',
      targetType: 'platform_session',
      targetId: session.id,
      ip: input.client.ip,
      userAgent: input.client.userAgent,
    });
    return {
      accessToken,
      expiresIn: this.config.platformJwtExpiresInSeconds,
      refreshToken: refresh.token,
      refreshExpiresAt: expiresAt,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        mustChangePassword: user.mustChangePassword,
      },
    };
  }

  private getDecoyHash(): Promise<string> {
    this.decoyHash ??= this.hasher.hash(`decoy-${Math.random()}-${Date.now()}`);
    return this.decoyHash;
  }
}

/** Rotation with reuse detection, sliding expiry, hard cap and idle logout (env-configured). */
@Injectable()
export class PlatformRefreshUseCase {
  constructor(
    private readonly users: PlatformUserRepository,
    private readonly sessions: PlatformSessionRepository,
    private readonly audit: PlatformAuditRepository,
    private readonly tokens: PlatformTokenIssuer,
    private readonly refreshTokens: RefreshTokens,
    private readonly config: AppConfig,
  ) {}

  async execute(rawToken: string | undefined, client: PlatformClient): Promise<PlatformAuthResult> {
    if (!rawToken) throw new UnauthorizedError(AUTH_REQUIRED);
    const now = utcNow();
    const session = await this.sessions.findByTokenHash(this.refreshTokens.hash(rawToken));
    if (!session) throw new UnauthorizedError(AUTH_REQUIRED);

    if (session.revokedAt) {
      if (session.replacedById) await this.handleReuse(session, client, now);
      throw new UnauthorizedError(AUTH_REQUIRED);
    }
    if (session.expiresAt <= now || session.absoluteExpiresAt <= now) {
      await this.sessions.revoke(session.id, 'expired', now);
      throw new UnauthorizedError(AUTH_REQUIRED);
    }
    const user = await this.users.findById(session.userId);
    if (!user?.isActive) {
      await this.sessions.revoke(session.id, 'user_inactive', now);
      throw new UnauthorizedError(AUTH_REQUIRED);
    }
    const idleMs = this.config.get('PLATFORM_IDLE_TIMEOUT_MINUTES') * MINUTE_MS;
    if (now.getTime() - session.lastUsedAt.getTime() > idleMs) {
      await this.sessions.revoke(session.id, 'idle_timeout', now);
      throw new UnauthorizedError(AUTH_REQUIRED);
    }

    const next = this.refreshTokens.generate();
    const expiresAt = new Date(
      Math.min(
        now.getTime() + this.config.get('PLATFORM_REFRESH_TOKEN_DAYS') * DAY_MS,
        session.absoluteExpiresAt.getTime(),
      ),
    );
    const rotated = await this.sessions.rotate(
      session.id,
      {
        userId: session.userId,
        refreshTokenHash: next.hash,
        userAgent: client.userAgent,
        ip: client.ip,
        expiresAt,
        absoluteExpiresAt: session.absoluteExpiresAt,
        lastUsedAt: now,
      },
      now,
    );
    if (!rotated) {
      await this.handleReuse(session, client, now);
      throw new UnauthorizedError(AUTH_REQUIRED);
    }
    return {
      accessToken: await this.tokens.issue({ userId: session.userId, sessionId: rotated.id }),
      expiresIn: this.config.platformJwtExpiresInSeconds,
      refreshToken: next.token,
      refreshExpiresAt: expiresAt,
    };
  }

  private async handleReuse(
    session: PlatformSessionEntity,
    client: PlatformClient,
    now: Date,
  ): Promise<void> {
    const revoked = await this.sessions.revokeChain(session.id, 'reuse_detected', now);
    await this.audit.record({
      actorId: session.userId,
      action: 'platform.auth.refresh.reuse',
      targetType: 'platform_session',
      targetId: session.id,
      ip: client.ip,
      userAgent: client.userAgent,
      after: { revokedSessions: revoked },
    });
  }
}

/** Idempotent: an unknown or already revoked token does nothing. */
@Injectable()
export class PlatformLogoutUseCase {
  constructor(
    private readonly sessions: PlatformSessionRepository,
    private readonly audit: PlatformAuditRepository,
    private readonly refreshTokens: RefreshTokens,
  ) {}

  async execute(rawToken: string | undefined, client: PlatformClient): Promise<void> {
    if (!rawToken) return;
    const session = await this.sessions.findByTokenHash(this.refreshTokens.hash(rawToken));
    if (!session || session.revokedAt) return;
    await this.sessions.revoke(session.id, 'logout', utcNow());
    await this.audit.record({
      actorId: session.userId,
      action: 'platform.auth.logout',
      targetType: 'platform_session',
      targetId: session.id,
      ip: client.ip,
      userAgent: client.userAgent,
    });
  }
}

/** Same password policy as tenants; ends the user's other sessions. */
@Injectable()
export class PlatformChangePasswordUseCase {
  constructor(
    private readonly users: PlatformUserRepository,
    private readonly sessions: PlatformSessionRepository,
    private readonly audit: PlatformAuditRepository,
    private readonly hasher: PasswordHasher,
  ) {}

  async execute(
    identity: PlatformIdentity,
    input: { currentPassword: string; newPassword: string },
    client: PlatformClient,
  ): Promise<void> {
    const user = await this.users.findById(identity.userId);
    if (!user) throw new UnauthorizedError(AUTH_REQUIRED);
    if (!(await this.hasher.verify(input.currentPassword, user.passwordHash))) {
      await this.audit.record({
        actorId: user.id,
        action: 'platform.auth.password.change.failure',
        targetType: 'platform_user',
        targetId: user.id,
        ip: client.ip,
        userAgent: client.userAgent,
        after: { reason: 'wrong_current_password' },
      });
      throw new UnauthorizedError('Current password is incorrect');
    }
    assertStrongPassword(input.newPassword, { email: user.email, name: user.name });
    if (await this.hasher.verify(input.newPassword, user.passwordHash)) {
      throw new ValidationError('The new password must differ from the current one');
    }
    await this.users.setPassword(user.id, await this.hasher.hash(input.newPassword), false);
    const revoked = await this.sessions.revokeOthers(
      user.id,
      identity.sessionId,
      'password_changed',
      utcNow(),
    );
    await this.audit.record({
      actorId: user.id,
      action: 'platform.auth.password.change',
      targetType: 'platform_user',
      targetId: user.id,
      ip: client.ip,
      userAgent: client.userAgent,
      after: { revokedSessions: revoked },
    });
  }
}

@Injectable()
export class PlatformMeUseCase {
  constructor(private readonly users: PlatformUserRepository) {}

  async execute(
    identity: PlatformIdentity,
  ): Promise<{ id: string; name: string; email: string; mustChangePassword: boolean }> {
    const user = await this.users.findById(identity.userId);
    if (!user?.isActive) throw new UnauthorizedError(AUTH_REQUIRED);
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      mustChangePassword: user.mustChangePassword,
    };
  }
}

/**
 * Bearer token to identity: a valid PLATFORM token (secret and audience) whose session is still
 * live with an active user. Checked on every platform request.
 */
@Injectable()
export class PlatformAuthenticateUseCase {
  constructor(
    private readonly tokens: PlatformTokenIssuer,
    private readonly sessions: PlatformSessionRepository,
  ) {}

  async execute(token: string): Promise<PlatformIdentity> {
    const identity = await this.tokens.verify(token);
    if (!identity) throw new UnauthorizedError(AUTH_REQUIRED);
    const usable = await this.sessions.findUsable(identity.sessionId, identity.userId, utcNow());
    if (!usable) throw new UnauthorizedError(AUTH_REQUIRED);
    return { ...identity, mustChangePassword: usable.mustChangePassword };
  }
}

/**
 * Bootstrap: creates a platform user (the `platform:create-admin` CLI). The password must pass
 * the policy; the user does not have to change it (they chose it).
 */
@Injectable()
export class CreatePlatformAdminUseCase {
  constructor(
    private readonly users: PlatformUserRepository,
    private readonly hasher: PasswordHasher,
  ) {}

  async execute(input: { name: string; email: string; password: string }): Promise<{ id: string }> {
    const name = input.name.trim();
    const email = input.email.trim().toLowerCase();
    if (!name) throw new ValidationError('A name is required');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      throw new ValidationError('A valid email is required');
    assertStrongPassword(input.password, { email, name });
    return this.users.create(
      { name, email, passwordHash: await this.hasher.hash(input.password), createdBy: null },
      {
        actorId: null,
        action: 'platform.user.create',
        targetType: 'platform_user',
        after: { name, email, via: 'cli' },
      },
    );
  }
}
