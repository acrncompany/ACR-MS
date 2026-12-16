import {
  applyDecorators,
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
  UseGuards,
  type CustomDecorator,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AppConfig } from '../../../core/config/app-config.js';
import { UnauthorizedError } from '../../../core/errors/app-error.js';
import { MarkPlatformRoute, PLATFORM_API_BASE } from '../../../core/http/platform-route.js';
import { AUTH_REQUIRED } from '../../auth/domain/auth.types.js';
import type { PlatformClient, PlatformIdentity } from '../domain/platform.contracts.js';
import type { PlatformActorContext } from '../domain/platform-tenants.use-cases.js';
import {
  PlatformAuthGuard,
  PlatformHostGuard,
  PlatformPasswordChangeGuard,
} from './platform-guards.js';

export const PLATFORM_PUBLIC_KEY = 'platformPublic';
/** Platform routes reachable without a platform access token (login, refresh, logout). */
export const PlatformPublic = (): CustomDecorator => SetMetadata(PLATFORM_PUBLIC_KEY, true);

export const PLATFORM_ALLOW_PASSWORD_CHANGE_KEY = 'platformAllowWhilePasswordChange';
export const AllowWhilePlatformPasswordChange = (): CustomDecorator =>
  SetMetadata(PLATFORM_ALLOW_PASSWORD_CHANGE_KEY, true);

/**
 * Every platform controller: the tenant guards step aside (marker), and the platform guards run:
 * platform host only, a platform token, then the forced password change gate.
 */
export const PlatformRoute = (): ClassDecorator & MethodDecorator =>
  applyDecorators(
    MarkPlatformRoute(),
    UseGuards(PlatformHostGuard, PlatformAuthGuard, PlatformPasswordChangeGuard),
  );

export type PlatformRequest = Request & { platformAuth?: PlatformIdentity };

export function platformClient(req: Request): PlatformClient {
  const userAgent = req.headers['user-agent'];
  return {
    ip: req.ip ?? null,
    userAgent: typeof userAgent === 'string' ? userAgent.slice(0, 512) : null,
  };
}

/** The verified platform identity of the caller (non-public platform routes only). */
export const CurrentPlatformUser = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  const auth = ctx.switchToHttp().getRequest<PlatformRequest>().platformAuth;
  if (!auth) throw new UnauthorizedError(AUTH_REQUIRED);
  return auth;
});

/** Identity plus client, for the audit rows of platform actions. */
export const PlatformActor = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): PlatformActorContext => {
    const req = ctx.switchToHttp().getRequest<PlatformRequest>();
    if (!req.platformAuth) throw new UnauthorizedError(AUTH_REQUIRED);
    return { identity: req.platformAuth, client: platformClient(req) };
  },
);

/** The platform refresh cookie: own name, scoped to the platform auth path only. */
export class PlatformRefreshCookie {
  static readonly PATH = `/${PLATFORM_API_BASE}/auth`;

  constructor(private readonly config: AppConfig) {}

  private get base() {
    return {
      httpOnly: true,
      secure: this.config.isProduction,
      sameSite: 'strict' as const,
      path: PlatformRefreshCookie.PATH,
    };
  }

  read(req: Request): string | undefined {
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const value = cookies?.[this.config.get('PLATFORM_REFRESH_COOKIE_NAME')];
    return typeof value === 'string' && value.length > 0 ? value : undefined;
  }

  set(res: Response, token: string, expiresAt: Date): void {
    res.cookie(this.config.get('PLATFORM_REFRESH_COOKIE_NAME'), token, {
      ...this.base,
      expires: expiresAt,
    });
  }

  clear(res: Response): void {
    res.clearCookie(this.config.get('PLATFORM_REFRESH_COOKIE_NAME'), this.base);
  }
}
