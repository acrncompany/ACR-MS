import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';
import { AppError, ForbiddenError, UnauthorizedError } from '../../../core/errors/app-error.js';
import { PLATFORM_ROUTE_KEY } from '../../../core/http/platform-route.js';
import { TenantContext } from '../../../core/tenant/tenant-context.js';
import { AUTH_REQUIRED } from '../domain/auth.types.js';
import { bearerToken } from './bearer-token.js';
import { AuthenticateRequestUseCase } from '../domain/authenticate-request.use-case.js';
import {
  ALLOW_PASSWORD_CHANGE_KEY,
  AuthenticatedRequest,
  CSRF_HEADER,
  CSRF_HEADER_VALUE,
  IS_PUBLIC_KEY,
} from './auth-http.js';

/**
 * Global guard: every route needs a valid access token unless it is marked @Public().
 * TenantFromTokenMiddleware already set the tenant context from the verified token; this guard
 * accepts the request only when the token's session row is live in that tenant (RLS), its user
 * ACTIVE and the tenant allowed to sign in. The host plays no part.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tenantContext: TenantContext,
    private readonly authenticate: AuthenticateRequestUseCase,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;
    // Platform routes are authenticated by the platform module's own guard (another secret,
    // another audience): a tenant token never opens them.
    if (isPlatformRoute(this.reflector, context)) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = bearerToken(request);
    if (!token || !this.tenantContext.hasTenant()) throw new UnauthorizedError(AUTH_REQUIRED);

    request.auth = await this.authenticate.execute(token, this.tenantContext.getTenantId());
    return true;
  }
}

function isPlatformRoute(reflector: Reflector, context: ExecutionContext): boolean {
  return (
    reflector.getAllAndOverride<boolean | undefined>(PLATFORM_ROUTE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]) === true
  );
}


/**
 * Runs after JwtAuthGuard. While the signed-in user still has a temporary password, only the
 * routes marked @AllowWhilePasswordChangeRequired() work; everything else answers 403.
 */
@Injectable()
export class PasswordChangeGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const auth = context.switchToHttp().getRequest<AuthenticatedRequest>().auth;
    if (!auth?.mustChangePassword) return true;
    const allowed = this.reflector.getAllAndOverride<boolean | undefined>(
      ALLOW_PASSWORD_CHANGE_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (allowed) return true;
    throw new AppError(
      'PASSWORD_CHANGE_REQUIRED',
      'You must change your temporary password before continuing',
      403,
    );
  }
}

/** Requires the custom header on cookie-authenticated endpoints (refresh, logout). */
@Injectable()
export class CsrfGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    if (request.headers[CSRF_HEADER] !== CSRF_HEADER_VALUE) {
      throw new ForbiddenError('Missing or invalid CSRF header');
    }
    return true;
  }
}

/**
 * Rate limits are counted per client IP (req.ip: the real client behind TRUST_PROXY hops). The
 * sign-in route also has a per-account limit (see `loginAccountTracker`).
 */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  protected override getTracker(req: Record<string, unknown>): Promise<string> {
    return Promise.resolve(String(req['ip']));
  }
}

/**
 * Tracker of the per-account sign-in limit: Firm ID + username, trimmed and lower-cased, so one
 * account cannot be guessed at from many IPs. Reads the raw body (validation runs later).
 */
export function loginAccountTracker(req: Record<string, unknown>): string {
  const body = (req['body'] ?? {}) as Record<string, unknown>;
  const part = (value: unknown) =>
    (typeof value === 'string' ? value : '').trim().toLowerCase().slice(0, 320);
  return `account|${part(body['firmCode'])}|${part(body['username'])}`;
}
