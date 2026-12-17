import { describe, expect, it } from 'vitest';
import { durationToSeconds, parseEnv } from './env.schema.js';

const valid = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  JWT_SECRET: 'x'.repeat(32),
  PLATFORM_JWT_SECRET: 'p'.repeat(32),
  APP_URL: 'http://localhost:4300/',
  PLATFORM_ORIGIN: 'http://platform.localhost:4301',
  CREDENTIAL_MASTER_KEY: Buffer.alloc(32, 7).toString('base64'),
};

describe('parseEnv', () => {
  it('defaults the access token lifetime to 15 minutes', () => {
    const env = parseEnv(valid);
    expect(env.JWT_EXPIRES_IN).toBe('15m');
    expect(durationToSeconds(env.JWT_EXPIRES_IN)).toBe(900);
  });

  it('takes the app and platform origins, dropping a trailing slash', () => {
    const env = parseEnv(valid);
    expect(env.APP_URL).toBe('http://localhost:4300');
    expect(env.PLATFORM_ORIGIN).toBe('http://platform.localhost:4301');
  });

  it('rejects an app or platform URL that is not a bare origin', () => {
    expect(() => parseEnv({ ...valid, APP_URL: 'http://localhost:4300/app' })).toThrow(/APP_URL/);
    expect(() => parseEnv({ ...valid, APP_URL: 'localhost:4300' })).toThrow(/APP_URL/);
    expect(() => parseEnv({ ...valid, PLATFORM_ORIGIN: 'ftp://platform.localhost' })).toThrow(
      /PLATFORM_ORIGIN/,
    );
  });

  it('defaults PASSWORD_POLICY to strict and accepts only strict or relaxed', () => {
    expect(parseEnv(valid).PASSWORD_POLICY).toBe('strict');
    expect(parseEnv({ ...valid, PASSWORD_POLICY: 'relaxed' }).PASSWORD_POLICY).toBe('relaxed');
    expect(() => parseEnv({ ...valid, PASSWORD_POLICY: 'off' })).toThrow(/PASSWORD_POLICY/);
  });

  it('rejects a missing JWT secret (no fallback)', () => {
    const rest: Record<string, string | undefined> = { ...valid };
    delete rest['JWT_SECRET'];
    expect(() => parseEnv(rest)).toThrow(/JWT_SECRET/);
  });

  it('requires a platform JWT secret that differs from the tenant one', () => {
    const rest: Record<string, string | undefined> = { ...valid };
    delete rest['PLATFORM_JWT_SECRET'];
    expect(() => parseEnv(rest)).toThrow(/PLATFORM_JWT_SECRET/);
    expect(() => parseEnv({ ...valid, PLATFORM_JWT_SECRET: valid.JWT_SECRET })).toThrow(
      /must differ/,
    );
  });

  it('rejects a JWT secret shorter than 32 characters', () => {
    expect(() => parseEnv({ ...valid, JWT_SECRET: 'short' })).toThrow(/at least 32/);
  });

  it('rejects the example placeholder as a secret', () => {
    expect(() => parseEnv({ ...valid, JWT_SECRET: 'change-me-' + 'x'.repeat(30) })).toThrow(
      /placeholder/,
    );
  });

  it('rejects a missing or malformed credential master key', () => {
    const rest: Record<string, string | undefined> = { ...valid };
    delete rest['CREDENTIAL_MASTER_KEY'];
    expect(() => parseEnv(rest)).toThrow(/CREDENTIAL_MASTER_KEY/);
    expect(() => parseEnv({ ...valid, CREDENTIAL_MASTER_KEY: 'short' })).toThrow(/32 random bytes/);
  });

  it('defaults the credential key id', () => {
    expect(parseEnv(valid).CREDENTIAL_KEY_ID).toBe('v1');
  });

  it('rejects a malformed token lifetime', () => {
    expect(() => parseEnv({ ...valid, JWT_EXPIRES_IN: 'soon' })).toThrow(/JWT_EXPIRES_IN/);
  });
});
