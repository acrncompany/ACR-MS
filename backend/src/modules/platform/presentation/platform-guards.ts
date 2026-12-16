import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AppConfig } from '../../../core/config/app-config.js';
import { AppError, NotFoundError, UnauthorizedError } from '../../../core/errors/app-error.js';
import { AUTH_REQUIRED } from '../../auth/domain/auth.types.js';
import { PlatformAuthenticateUseCase } from '../domain/platform-auth.use-cases.js';
import type { PlatformIdentity } from '../domain/platform.contracts.js';

// Keys are repeated here (not imported from platform-http) to avoid an import cycle.
const PUBLIC_KEY = 'platformPublic';
const ALLOW_PASSWORD_CHANGE_KEY = 'platformAllowWhilePasswordChange';

type PlatformRequest = Request & { platformAuth?: PlatformIdentity };

/**
 * The platform API answers only for PLATFORM_ORIGIN; anywhere else it does not exist (404).
 * The raw Host header (host:port) must be PLATFORM_ORIGIN's host, and a browser Origin header,
 * when sent, must be PLATFORM_ORIGIN itself. X-Forwarded-Host is never read (the proxy must pass
 * the original Host through, e.g. Nginx `proxy_set_header Host $host`).
 */
@Injectable()
export class PlatformHostGuard implements CanActivate {
  constructor(private readonly config: AppConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const { headers } = context.switchToHttp().getRequest<Request>();
    const host = typeof headers.host === 'string' ? headers.host.toLowerCase() : '';
    if (host !== this.config.platformHost) throw new NotFoundError();
    const origin = headers.origin;
    if (origin !== undefined && origin !== this.config.get('PLATFORM_ORIGIN')) {
      throw new NotFoundError();
    }
    return true;
  }
}

/** A valid PLATFORM access token (own secret and audience) with a live session. */
@Injectable()
export class PlatformAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authenticate: PlatformAuthenticateUseCase,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;
    const request = context.switchToHttp().getRequest<PlatformRequest>();
    const header = request.headers.authorization;
    const [scheme, token] = typeof header === 'string' ? header.split(' ') : [];
    if (scheme?.toLowerCase() !== 'bearer' || !token) throw new UnauthorizedError(AUTH_REQUIRED);
    request.platformAuth = await this.authenticate.execute(token);
    return true;
  }
}

/** While the platform user must change their password, only the allowed routes work. */
@Injectable()
export class PlatformPasswordChangeGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const auth = context.switchToHttp().getRequest<PlatformRequest>().platformAuth;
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
