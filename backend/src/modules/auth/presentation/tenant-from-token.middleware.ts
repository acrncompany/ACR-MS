import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { isPlatformPath } from '../../../core/http/platform-route.js';
import { TenantContext } from '../../../core/tenant/tenant-context.js';
import { TokenIssuer } from '../domain/token-issuer.js';
import { bearerToken } from './bearer-token.js';

/**
 * Runs the rest of the request in the tenant named by a VALID access token (signature, HS256,
 * tenant audience, expiry), so RLS applies to everything below. This alone trusts nothing:
 * JwtAuthGuard then requires the token's session row to be live INSIDE that tenant (RLS), with an
 * ACTIVE user and a tenant that may sign in, before any handler runs.
 *
 * The tenant never comes from the host, a header, the query or the body. Without a valid token
 * the request continues without a tenant: public routes (login, refresh, invite) find theirs from
 * the Firm ID / the cookie / the invite token, and every other route answers 401 in the guard.
 */
@Injectable()
export class TenantFromTokenMiddleware implements NestMiddleware {
  constructor(
    private readonly tokens: TokenIssuer,
    private readonly tenantContext: TenantContext,
  ) {}

  async use(req: Request, _res: Response, next: NextFunction): Promise<void> {
    // The platform API has its own tokens and guards and never runs in a tenant context.
    const token = isPlatformPath(req.originalUrl) ? null : bearerToken(req);
    const identity = token ? await this.tokens.verify(token) : null;
    if (!identity) return next();
    this.tenantContext.run(identity.tenantId, () => next());
  }
}
