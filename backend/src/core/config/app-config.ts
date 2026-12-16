import { Injectable } from '@nestjs/common';
import 'dotenv/config';
import { Env, durationToSeconds, parseEnv } from './env.schema.js';

/**
 * Typed, validated environment. Construction throws when a variable is missing or invalid,
 * so the application cannot start with a bad configuration.
 */
@Injectable()
export class AppConfig {
  private readonly env: Env = parseEnv(process.env);

  get<K extends keyof Env>(key: K): Env[K] {
    return this.env[key];
  }

  get jwtExpiresInSeconds(): number {
    return durationToSeconds(this.env.JWT_EXPIRES_IN);
  }

  get platformJwtExpiresInSeconds(): number {
    return durationToSeconds(this.env.PLATFORM_JWT_EXPIRES_IN);
  }

  /** Host (and port, when not the default) of the platform app, e.g. platform.localhost:4301. */
  get platformHost(): string {
    return new URL(this.env.PLATFORM_ORIGIN).host.toLowerCase();
  }

  /** The only two browser origins allowed by CORS: the tenant app and the platform app. */
  get corsOrigins(): string[] {
    return [this.env.APP_URL, this.env.PLATFORM_ORIGIN];
  }

  get isProduction(): boolean {
    return this.env.NODE_ENV === 'production';
  }
}
