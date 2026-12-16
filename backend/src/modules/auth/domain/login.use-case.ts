import { Injectable, Logger } from '@nestjs/common';
import { TenantContext } from '../../../core/tenant/tenant-context.js';
import { AppConfig } from '../../../core/config/app-config.js';
import { UnauthorizedError } from '../../../core/errors/app-error.js';
import { utcNow } from '../../../core/utils/clock.js';
import { RecordAuditUseCase } from '../../audit/domain/record-audit.use-case.js';
import { GetSessionPolicyUseCase } from '../../tenant/domain/get-tenant.use-cases.js';
import { FindSignInTenantUseCase } from '../../tenant/domain/resolve-tenant.use-cases.js';
import { FindUserByUsernameUseCase } from '../../user/domain/find-user-by-username.use-case.js';
import { normalizeUsername } from '../../user/domain/username.js';
import {
  RecordLoginFailureUseCase,
  RecordLoginSuccessUseCase,
} from '../../user/domain/login-state.use-cases.js';
import { AuthResult, ClientContext } from './auth.types.js';
import { PasswordHasher } from './password-hasher.js';
import { RefreshTokens } from './refresh-tokens.js';
import { SessionRepository } from './session.repository.js';
import { TokenIssuer } from './token-issuer.js';

export interface LoginInput {
  /** The Firm ID (firmCode, any case) typed on the sign-in form. */
  firmCode: string;
  /** The username (any case); never an email lookup. */
  username: string;
  password: string;
  client: ClientContext;
}

export interface LoginResult extends AuthResult {
  user: {
    id: string;
    name: string;
    username: string;
    email: string | null;
    mustChangePassword: boolean;
  };
}

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

/**
 * ONE domain serves every firm: the Firm ID on the form picks the tenant (only an existing firm
 * that is ACTIVE, or TRIAL before its end), then the user is looked up by username INSIDE that
 * tenant's context (RLS), i.e. by (tenantId, username). A user of firm A typing firm B's ID finds
 * nobody. Email is never used to sign in.
 *
 * Every failure (unknown firm, blocked firm, unknown username, wrong password, locked or disabled
 * account) returns the same "Invalid credentials" error, and a password hash check always runs
 * (against a decoy when there is no real hash), so neither the message nor the response time
 * reveals which firms or usernames exist or which accounts are locked.
 */
@Injectable()
export class LoginUseCase {
  private readonly logger = new Logger(LoginUseCase.name);
  private decoyHash?: Promise<string>;

  constructor(
    private readonly findTenant: FindSignInTenantUseCase,
    private readonly tenantContext: TenantContext,
    private readonly findUserByUsername: FindUserByUsernameUseCase,
    private readonly recordFailure: RecordLoginFailureUseCase,
    private readonly recordSuccess: RecordLoginSuccessUseCase,
    private readonly getPolicy: GetSessionPolicyUseCase,
    private readonly hasher: PasswordHasher,
    private readonly tokens: TokenIssuer,
    private readonly refreshTokens: RefreshTokens,
    private readonly sessions: SessionRepository,
    private readonly audit: RecordAuditUseCase,
    private readonly config: AppConfig,
  ) {}

  async execute(input: LoginInput): Promise<LoginResult> {
    const tenant = await this.findTenant.execute(input.firmCode);
    if (!tenant) {
      // No tenant to audit in: log it (never the password) and fail like any other case.
      await this.hasher.verify(input.password, await this.getDecoyHash());
      this.logger.warn(
        { firmCode: input.firmCode.slice(0, 64), ip: input.client.ip },
        'Sign-in with an unknown Firm ID',
      );
      throw new UnauthorizedError();
    }
    return this.tenantContext.run(tenant.id, async () => {
      if (!tenant.canSignIn) {
        await this.hasher.verify(input.password, await this.getDecoyHash());
        await this.audit.execute({
          action: 'auth.login.failure',
          entity: 'tenant',
          entityId: tenant.id,
          changes: {
            reason: 'tenant_blocked',
            username: normalizeUsername(input.username).slice(0, 64),
          },
          ip: input.client.ip,
        });
        throw new UnauthorizedError();
      }
      return this.signIn(input);
    });
  }

  /** Runs in the tenant's context: the user lookup is (tenantId, username). */
  private async signIn(input: LoginInput): Promise<LoginResult> {
    const username = normalizeUsername(input.username);
    const user = await this.findUserByUsername.execute(username);
    // A hash check always runs (decoy for unknown usernames and for users without a password yet),
    // so timing does not reveal which case failed. No password = never a match.
    const verified = await this.hasher.verify(
      input.password,
      user?.passwordHash ?? (await this.getDecoyHash()),
    );
    const passwordMatches = verified && !!user?.passwordHash;
    const now = utcNow();

    if (!user) {
      await this.audit.execute({
        action: 'auth.login.failure',
        entity: 'user',
        changes: { reason: 'unknown_username', username: username.slice(0, 64) },
        ip: input.client.ip,
      });
      throw new UnauthorizedError();
    }

    if (user.lockedUntil && user.lockedUntil > now) {
      await this.failureAudit(user.id, 'locked', input);
      throw new UnauthorizedError();
    }

    if (!passwordMatches) {
      const lockUntil = new Date(now.getTime() + this.config.get('LOGIN_LOCK_MINUTES') * MINUTE_MS);
      const result = await this.recordFailure.execute(
        user.id,
        now,
        this.config.get('LOGIN_MAX_FAILURES'),
        lockUntil,
      );
      await this.failureAudit(user.id, 'wrong_password', input, {
        failedLoginCount: result.failedLoginCount,
      });
      if (result.lockedNow) {
        await this.audit.execute({
          action: 'auth.login.lockout',
          entity: 'user',
          entityId: user.id,
          userId: user.id,
          changes: { lockedUntil: result.lockedUntil?.toISOString() ?? null },
          ip: input.client.ip,
        });
      }
      throw new UnauthorizedError();
    }

    if (user.status !== 'ACTIVE') {
      await this.failureAudit(user.id, 'user_disabled', input);
      throw new UnauthorizedError();
    }

    const policy = await this.getPolicy.execute();
    const absoluteExpiresAt = new Date(now.getTime() + policy.sessionMaxDays * DAY_MS);
    const expiresAt = new Date(
      Math.min(now.getTime() + policy.refreshTokenDays * DAY_MS, absoluteExpiresAt.getTime()),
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
    await this.recordSuccess.execute(user.id, now);

    const accessToken = await this.tokens.issue({
      userId: user.id,
      tenantId: user.tenantId,
      sessionId: session.id,
    });
    await this.audit.execute({
      action: 'auth.login.success',
      entity: 'session',
      entityId: session.id,
      userId: user.id,
      ip: input.client.ip,
    });

    return {
      accessToken,
      expiresIn: this.config.jwtExpiresInSeconds,
      refreshToken: refresh.token,
      refreshExpiresAt: expiresAt,
      user: {
        id: user.id,
        name: user.name,
        username: user.username,
        email: user.email,
        mustChangePassword: user.mustChangePassword,
      },
    };
  }

  private failureAudit(
    userId: string,
    reason: string,
    input: LoginInput,
    extra: Record<string, unknown> = {},
  ): Promise<void> {
    return this.audit.execute({
      action: 'auth.login.failure',
      entity: 'user',
      entityId: userId,
      userId,
      changes: { reason, ...extra },
      ip: input.client.ip,
    });
  }

  /** A hash of a random value, computed once, used only to equalise timing. */
  private getDecoyHash(): Promise<string> {
    this.decoyHash ??= this.hasher.hash(`decoy-${Math.random()}-${Date.now()}`);
    return this.decoyHash;
  }
}
