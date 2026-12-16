import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AppConfig } from '../../../core/config/app-config.js';
import { PlatformIdentity, PlatformTokenIssuer } from '../domain/platform.contracts.js';

const ALGORITHM = 'HS256';
/** Platform tokens: own secret (PLATFORM_JWT_SECRET) AND own audience, so a tenant token fails. */
export const PLATFORM_TOKEN_AUDIENCE = 'acrms-platform';

@Injectable()
export class JwtPlatformTokenIssuer extends PlatformTokenIssuer {
  private readonly jwt: JwtService;

  constructor(config: AppConfig) {
    super();
    // A private JwtService: never shared with the tenant AuthModule's instance.
    this.jwt = new JwtService({
      secret: config.get('PLATFORM_JWT_SECRET'),
      signOptions: {
        algorithm: ALGORITHM,
        audience: PLATFORM_TOKEN_AUDIENCE,
        expiresIn: config.platformJwtExpiresInSeconds,
      },
      verifyOptions: { algorithms: [ALGORITHM], audience: PLATFORM_TOKEN_AUDIENCE },
    });
  }

  issue(identity: PlatformIdentity): Promise<string> {
    return this.jwt.signAsync({ sub: identity.userId, sid: identity.sessionId });
  }

  async verify(token: string): Promise<PlatformIdentity | null> {
    try {
      const payload = await this.jwt.verifyAsync<Record<string, unknown>>(token);
      const { sub, sid, tid } = payload;
      // A tenant-shaped token (with a tenant id) is never a platform token.
      if (typeof sub !== 'string' || typeof sid !== 'string' || tid !== undefined) return null;
      return { userId: sub, sessionId: sid };
    } catch {
      return null;
    }
  }
}
