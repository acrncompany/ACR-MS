import 'reflect-metadata';
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { AppConfig } from '../src/core/config/app-config.js';
import { ScryptPasswordHasher } from '../src/modules/auth/data/scrypt-password-hasher.js';
import { TokenIssuer } from '../src/modules/auth/domain/token-issuer.js';
import { CSRF_HEADER_VALUE } from '../src/modules/auth/presentation/auth-http.js';
import { insertTestTenant, testFirmCode } from './support/fixtures.js';

/**
 * End-to-end tests of authentication against the real database (docker compose) and the real
 * HTTP stack: ONE domain for every firm (tenant chosen by the Firm ID at sign-in, then only by the
 * verified token + session row), httpOnly refresh cookie, rotation, reuse detection, lockout,
 * expiry limits, suspended tenants, rate limits, the proxy client IP and cross-tenant isolation.
 */

const PASSWORD = 'Correct-Horse-9';
const COOKIE = process.env.REFRESH_COOKIE_NAME ?? 'acrms_rt';

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be set for the auth integration test`);
  return value;
}

const owner = new pg.Pool({ connectionString: env('MIGRATION_DATABASE_URL') });
const suffix = randomUUID().slice(0, 8);
interface TestTenant {
  id: string;
  /** The Firm ID. */
  firmCode: string;
}
const tenantA: TestTenant = { id: randomUUID(), firmCode: testFirmCode() };
const tenantB: TestTenant = { id: randomUUID(), firmCode: testFirmCode() };
const roleA = randomUUID();
const positionA = randomUUID();
const deptA = randomUUID();

let app: INestApplication;
let counter = 0;

/** Raised well above anything a test does; one test builds a second app with low limits. */
function useGenerousRateLimits(): void {
  process.env.THROTTLE_LOGIN_LIMIT = '1000';
  process.env.THROTTLE_LOGIN_ACCOUNT_LIMIT = '1000';
  process.env.THROTTLE_REFRESH_LIMIT = '1000';
  process.env.THROTTLE_DEFAULT_LIMIT = '1000';
}

async function createApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const created = moduleRef.createNestApplication();
  configureApp(created, created.get(AppConfig));
  await created.init();
  return created;
}

async function createUser(
  tenantId: string,
  overrides: {
    status?: string;
    positionId?: string | null;
    username?: string;
    email?: string | null;
  } = {},
): Promise<{ id: string; username: string; email: string | null }> {
  const hash = await new ScryptPasswordHasher().hash(PASSWORD);
  const id = randomUUID();
  const username = overrides.username ?? `user${++counter}.${suffix}`;
  const email = overrides.email === undefined ? `${username}@auth.test` : overrides.email;
  await owner.query(
    `INSERT INTO users (id, "tenantId", email, name, username, "passwordHash", status, "positionId")
     VALUES ($1, $2, $3, 'Test User', $4, $5, $6::"UserStatus", $7)`,
    [
      id,
      tenantId,
      email,
      username,
      hash,
      overrides.status ?? 'ACTIVE',
      overrides.positionId ?? null,
    ],
  );
  return { id, username, email };
}

interface Login {
  accessToken: string;
  cookie: string;
  setCookie: string;
  status: number;
}

function cookieValue(setCookie: string[] | undefined): string {
  const header = setCookie?.find((c) => c.startsWith(`${COOKIE}=`)) ?? '';
  return header.split(';')[0].slice(COOKIE.length + 1);
}

async function login(tenant: TestTenant, username: string, password = PASSWORD): Promise<Login> {
  const res = await request(app.getHttpServer())
    .post('/api/v1/auth/login')
    .send({ firmCode: tenant.firmCode, username, password });
  const setCookie = (res.headers['set-cookie'] as unknown as string[] | undefined) ?? [];
  return {
    status: res.status,
    accessToken: (res.body as { accessToken?: string }).accessToken ?? '',
    cookie: cookieValue(setCookie),
    setCookie: setCookie.find((c) => c.startsWith(`${COOKIE}=`)) ?? '',
  };
}

/** Cookie endpoints: no Host, Firm ID or token; the tenant comes from the cookie's session. */
const post = (path: string, cookie?: string, csrf = true) => {
  const req = request(app.getHttpServer()).post(`/api/v1/auth/${path}`);
  if (cookie) req.set('Cookie', `${COOKIE}=${cookie}`);
  if (csrf) req.set('X-Requested-With', CSRF_HEADER_VALUE);
  return req;
};

const me = (token: string) =>
  request(app.getHttpServer()).get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`);

const q = async <T extends pg.QueryResultRow>(sql: string, params: unknown[] = []): Promise<T[]> =>
  (await owner.query<T>(sql, params)).rows;

const auditActions = async (userId: string): Promise<string[]> =>
  (
    await q<{ action: string }>(
      `SELECT action FROM audit_logs WHERE "userId" = $1 ORDER BY "createdAt", id`,
      [userId],
    )
  ).map((r) => r.action);

beforeAll(async () => {
  useGenerousRateLimits();
  for (const [t, name] of [
    [tenantA, 'Tenant A'],
    [tenantB, 'Tenant B'],
  ] as const) {
    await insertTestTenant(owner, { id: t.id, name, firmCode: t.firmCode });
    await owner.query(
      `INSERT INTO tenant_settings ("tenantId", "idleTimeoutMinutes", "sessionMaxDays", "refreshTokenDays")
       VALUES ($1, NULL, 30, 7)`,
      [t.id],
    );
  }
  await owner.query(
    `INSERT INTO roles (id, "tenantId", key, name) VALUES ($1, $2, 'r', 'Tester')`,
    [roleA, tenantA.id],
  );
  await owner.query(
    `INSERT INTO role_permissions ("tenantId", "roleId", "permissionId")
     SELECT $1, $2, id FROM permissions WHERE key = 'dashboard.view'`,
    [tenantA.id, roleA],
  );
  await owner.query(
    `INSERT INTO org_departments (id, "tenantId", code, name) VALUES ($1, $2, 'D', 'Dept')`,
    [deptA, tenantA.id],
  );
  await owner.query(
    `INSERT INTO org_positions (id, "tenantId", "departmentId", "roleId", code, name)
     VALUES ($1, $2, $3, $4, 'P', 'Position')`,
    [positionA, tenantA.id, deptA, roleA],
  );
  app = await createApp();
});

afterAll(async () => {
  await app.close();
  const ids = [tenantA.id, tenantB.id];
  const client = await owner.connect();
  try {
    // audit_logs is append-only; the owner role lifts the trigger just for this cleanup.
    await client.query(`ALTER TABLE audit_logs DISABLE TRIGGER USER`);
    await client.query(`DELETE FROM audit_logs WHERE "tenantId" = ANY($1)`, [ids]);
    await client.query(`ALTER TABLE audit_logs ENABLE TRIGGER USER`);
    for (const table of [
      'sessions',
      'user_roles',
      'role_permissions',
      'users',
      'org_positions',
      'org_departments',
      'roles',
      'tenant_settings',
    ]) {
      await client.query(`DELETE FROM ${table} WHERE "tenantId" = ANY($1)`, [ids]);
    }
    await client.query(`DELETE FROM tenants WHERE id = ANY($1)`, [ids]);
  } finally {
    client.release();
  }
  await owner.end();
});

describe('login', () => {
  it('signs in, sets an httpOnly SameSite=Strict cookie scoped to the auth path, and stores only a hash', async () => {
    const user = await createUser(tenantA.id);
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        firmCode: ` ${tenantA.firmCode.toLowerCase()} `,
        username: user.username.toUpperCase(),
        password: PASSWORD,
      });

    expect(res.status).toBe(200);
    const body = res.body as Record<string, unknown>;
    expect(typeof body.accessToken).toBe('string');
    expect(body).not.toHaveProperty('refreshToken');

    const setCookie = (res.headers['set-cookie'] as unknown as string[])[0];
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Strict/i);
    expect(setCookie).toMatch(/Path=\/api\/v1\/auth/);
    expect(setCookie).not.toMatch(/;\s*Secure/i); // development: plain HTTP

    const raw = cookieValue([setCookie]);
    const [session] = await q<{ refreshTokenHash: string }>(
      `SELECT "refreshTokenHash" FROM sessions WHERE "userId" = $1`,
      [user.id],
    );
    expect(session.refreshTokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(session.refreshTokenHash).not.toContain(raw);

    const [row] = await q<{ lastLoginAt: Date | null }>(
      `SELECT "lastLoginAt" FROM users WHERE id = $1`,
      [user.id],
    );
    expect(row.lastLoginAt).not.toBeNull();
    expect(await auditActions(user.id)).toContain('auth.login.success');
  });

  it('gives the same generic error for unknown firm, unknown user, wrong password and blocked firm', async () => {
    const user = await createUser(tenantA.id);
    const userB = await createUser(tenantB.id);
    const attempt = (firmCode: string, username: string, password: string) =>
      request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ firmCode, username, password });

    const cases: Record<string, request.Response> = {
      unknownFirm: await attempt('NOBODY999', user.username, PASSWORD),
      malformedFirm: await attempt('no such firm!', user.username, PASSWORD),
      unknownUser: await attempt(tenantA.firmCode, `ghost.${suffix}`, PASSWORD),
      wrongPassword: await attempt(tenantA.firmCode, user.username, 'nope'),
      // The email is contact data only: typed as the username it matches nobody.
      emailAsUsername: await attempt(tenantA.firmCode, user.email!, PASSWORD),
    };
    await q(`UPDATE tenants SET status = 'SUSPENDED' WHERE id = $1`, [tenantB.id]);
    try {
      cases.blockedFirm = await attempt(tenantB.firmCode, userB.username, PASSWORD);
    } finally {
      await q(`UPDATE tenants SET status = 'ACTIVE' WHERE id = $1`, [tenantB.id]);
    }

    for (const [name, res] of Object.entries(cases)) {
      expect(res.status, name).toBe(401);
      expect((res.body as { message: string }).message, name).toBe('Invalid credentials');
      expect(res.headers['set-cookie'], name).toBeUndefined();
    }
    expect(await auditActions(user.id)).toContain('auth.login.failure');
    // The blocked firm's attempt is audited in that firm (no user is named in the row).
    const [blocked] = await q<{ changes: { reason: string } }>(
      `SELECT changes FROM audit_logs WHERE "tenantId" = $1 AND action = 'auth.login.failure'
       AND entity = 'tenant' ORDER BY "createdAt" DESC LIMIT 1`,
      [tenantB.id],
    );
    expect(blocked.changes.reason).toBe('tenant_blocked');
  });

  it('runs a password hash for every failure, so timing does not tell the cases apart', async () => {
    const user = await createUser(tenantA.id);
    const time = async (firmCode: string, username: string) => {
      const started = performance.now();
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ firmCode, username, password: 'nope' });
      return performance.now() - started;
    };
    // Warm-up (the decoy hash is computed once).
    await time('NOBODY999', user.username);
    const unknownFirm = await time('NOBODY999', user.username);
    const wrongPassword = await time(tenantA.firmCode, user.username);
    // Both are dominated by one scrypt verification; no fast path for an unknown firm.
    expect(unknownFirm).toBeGreaterThan(wrongPassword * 0.3);
  });

  it('locks the account after repeated failures, then lets it in again once the lock expires', async () => {
    const user = await createUser(tenantA.id);
    for (let i = 0; i < 5; i++)
      expect((await login(tenantA, user.username, 'bad')).status).toBe(401);

    // Locked: even the right password is refused, with the same message.
    const locked = await login(tenantA, user.username);
    expect(locked.status).toBe(401);
    expect(locked.cookie).toBe('');
    expect(await auditActions(user.id)).toContain('auth.login.lockout');

    await q(`UPDATE users SET "lockedUntil" = now() - interval '1 minute' WHERE id = $1`, [
      user.id,
    ]);
    expect((await login(tenantA, user.username)).status).toBe(200);
    const [row] = await q<{ failedLoginCount: number; lockedUntil: Date | null }>(
      `SELECT "failedLoginCount", "lockedUntil" FROM users WHERE id = $1`,
      [user.id],
    );
    expect(row).toEqual({ failedLoginCount: 0, lockedUntil: null });
  });

  it('signs in with the username in any case and the Firm ID in any case', async () => {
    const user = await createUser(tenantA.id, { username: `mixed.case.${suffix}` });
    for (const [firmCode, username] of [
      [tenantA.firmCode.toLowerCase(), user.username.toUpperCase()],
      [` ${tenantA.firmCode} `, ` Mixed.Case.${suffix} `],
    ]) {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ firmCode, username, password: PASSWORD });
      expect(res.status, `${firmCode}/${username}`).toBe(200);
    }
  });

  it('keeps the same username in two firms apart: each signs in to its own firm only', async () => {
    const username = `twin.${suffix}`;
    const inA = await createUser(tenantA.id, { username });
    const inB = await createUser(tenantB.id, { username });
    const loginA = await login(tenantA, username);
    const loginB = await login(tenantB, username);
    expect([loginA.status, loginB.status]).toEqual([200, 200]);
    const sessions = await q<{ userId: string; tenantId: string }>(
      `SELECT "userId", "tenantId" FROM sessions WHERE "userId" = ANY($1)`,
      [[inA.id, inB.id]],
    );
    expect(sessions).toEqual(
      expect.arrayContaining([
        { userId: inA.id, tenantId: tenantA.id },
        { userId: inB.id, tenantId: tenantB.id },
      ]),
    );
    expect(sessions).toHaveLength(2);
    // Each token reads its own firm.
    const meA = await me(loginA.accessToken);
    const meB = await me(loginB.accessToken);
    expect((meA.body as { user: { id: string } }).user.id).toBe(inA.id);
    expect((meB.body as { user: { id: string } }).user.id).toBe(inB.id);
  });

  it('no longer accepts an email login (old body shape = 400; email typed as username = 401)', async () => {
    const user = await createUser(tenantA.id);
    const oldShape = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ firmCode: tenantA.firmCode, email: user.email, password: PASSWORD });
    expect(oldShape.status).toBe(400);
    const oldFirmId = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ firmId: tenantA.firmCode, username: user.username, password: PASSWORD });
    expect(oldFirmId.status).toBe(400);
    expect((await login(tenantA, user.email!)).status).toBe(401);
  });

  it('signs in a user who has no email at all', async () => {
    const user = await createUser(tenantA.id, { email: null });
    const res = await login(tenantA, user.username);
    expect(res.status).toBe(200);
    const body = (await me(res.accessToken)).body as { user: { email: string | null } };
    expect(body.user.email).toBeNull();
  });

  it('refuses a disabled user', async () => {
    const user = await createUser(tenantA.id, { status: 'DISABLED' });
    expect((await login(tenantA, user.username)).status).toBe(401);
  });

  it("refuses a user of firm A who types firm B's ID (the lookup is per firm)", async () => {
    const user = await createUser(tenantA.id);
    expect((await login(tenantB, user.username)).status).toBe(401);
    expect((await login(tenantA, user.username)).status).toBe(200);
  });

  it('rejects a tenantId in the login body and ignores tenant hints in headers', async () => {
    const user = await createUser(tenantA.id);
    const withBodyTenant = await request(app.getHttpServer()).post('/api/v1/auth/login').send({
      firmCode: tenantA.firmCode,
      username: user.username,
      password: PASSWORD,
      tenantId: tenantB.id,
    });
    expect(withBodyTenant.status).toBe(400);

    // Headers naming tenant B change nothing: the session is tenant A's.
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Tenant-Id', tenantB.id)
      .set('Host', `${tenantB.firmCode.toLowerCase()}.localhost`)
      .send({ firmCode: tenantA.firmCode, username: user.username, password: PASSWORD });
    expect(res.status).toBe(200);
    const [session] = await q<{ tenantId: string }>(
      `SELECT "tenantId" FROM sessions WHERE "userId" = $1`,
      [user.id],
    );
    expect(session.tenantId).toBe(tenantA.id);
  });
});

describe('access control', () => {
  it('protects every route by default and leaves health public', async () => {
    const server = app.getHttpServer();
    expect((await request(server).get('/api/v1/auth/me')).status).toBe(401);
    expect((await me('garbage')).status).toBe(401);
    expect((await request(server).get('/api/v1/health')).status).toBe(200);
  });

  it('returns the profile with permissions, branches and tenant from /me', async () => {
    const user = await createUser(tenantA.id, { positionId: positionA });
    await q(`INSERT INTO user_roles ("tenantId", "userId", "roleId") VALUES ($1, $2, $3)`, [
      tenantA.id,
      user.id,
      roleA,
    ]);
    const { accessToken } = await login(tenantA, user.username);
    const res = await me(accessToken);

    expect(res.status).toBe(200);
    const body = res.body as Record<string, unknown> & {
      user: Record<string, unknown>;
      tenant: { name: string };
      permissions: string[];
      position: { name: string };
      department: { name: string };
    };
    expect(body.permissions).toEqual(['dashboard.view']);
    expect(body.tenant.name).toBe('Tenant A');
    expect(body.position.name).toBe('Position');
    expect(body.department.name).toBe('Dept');
    expect(body.user.username).toBe(user.username);
    expect(JSON.stringify(body)).not.toMatch(/passwordHash|refreshTokenHash/);
  });

  it('takes the tenant only from the token: tenant headers, query and body are ignored', async () => {
    const user = await createUser(tenantA.id);
    const { accessToken } = await login(tenantA, user.username);
    const res = await request(app.getHttpServer())
      .get(`/api/v1/auth/me?tenantId=${tenantB.id}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .set('X-Tenant-Id', tenantB.id)
      .set('Host', `${tenantB.firmCode.toLowerCase()}.localhost`);
    expect(res.status).toBe(200);
    expect((res.body as { tenant: { name: string } }).tenant.name).toBe('Tenant A');
  });

  it("does not let tenant A's session open tenant B, even with a validly signed token", async () => {
    const user = await createUser(tenantA.id);
    const { accessToken } = await login(tenantA, user.username);
    const [session] = await q<{ id: string }>(`SELECT id FROM sessions WHERE "userId" = $1`, [
      user.id,
    ]);
    // A token naming tenant B for tenant A's live session (as if the JWT secret had leaked): the
    // session row is not found under tenant B's RLS context, so nothing opens.
    const forged = await app
      .get(TokenIssuer)
      .issue({ userId: user.id, tenantId: tenantB.id, sessionId: session.id });
    expect((await me(forged)).status).toBe(401);
    expect((await me(accessToken)).status).toBe(200);
  });

  it('refreshes from the cookie alone (no host, no Firm ID) and stays in its own tenant', async () => {
    const user = await createUser(tenantA.id);
    const { cookie } = await login(tenantA, user.username);
    const res = await post('refresh', cookie);
    expect(res.status).toBe(200);
    const fresh = (res.body as { accessToken: string }).accessToken;
    expect(((await me(fresh)).body as { tenant: { name: string } }).tenant.name).toBe('Tenant A');
  });

  it('blocks a disabled user immediately, even with a valid access token', async () => {
    const user = await createUser(tenantA.id);
    const { accessToken, cookie } = await login(tenantA, user.username);
    await q(`UPDATE users SET status = 'DISABLED' WHERE id = $1`, [user.id]);
    expect((await me(accessToken)).status).toBe(401);
    expect((await post('refresh', cookie)).status).toBe(401);
  });

  it('blocks a suspended tenant for login, refresh and valid access tokens', async () => {
    const user = await createUser(tenantB.id);
    const { accessToken, cookie } = await login(tenantB, user.username);
    expect((await me(accessToken)).status).toBe(200);

    await q(`UPDATE tenants SET status = 'SUSPENDED' WHERE id = $1`, [tenantB.id]);
    try {
      expect((await login(tenantB, user.username)).status).not.toBe(200);
      expect((await post('refresh', cookie)).status).not.toBe(200);
      expect((await me(accessToken)).status).not.toBe(200);
    } finally {
      await q(`UPDATE tenants SET status = 'ACTIVE' WHERE id = $1`, [tenantB.id]);
    }
    // The refresh attempt while blocked ended that session for good; signing in again works.
    const [session] = await q<{ revokedReason: string }>(
      `SELECT "revokedReason" FROM sessions WHERE "userId" = $1`,
      [user.id],
    );
    expect(session.revokedReason).toBe('tenant_blocked');
    expect((await me(accessToken)).status).toBe(401);
    expect((await login(tenantB, user.username)).status).toBe(200);
  });
});

describe('refresh', () => {
  it('rotates the refresh token and links the old session to the new one', async () => {
    const user = await createUser(tenantA.id);
    const first = await login(tenantA, user.username);
    const res = await post('refresh', first.cookie);

    expect(res.status).toBe(200);
    const next = cookieValue(res.headers['set-cookie'] as unknown as string[]);
    expect(next).not.toBe('');
    expect(next).not.toBe(first.cookie);
    expect((await me((res.body as { accessToken: string }).accessToken)).status).toBe(200);

    const sessions = await q<{
      revokedAt: Date | null;
      revokedReason: string | null;
      replacedById: string | null;
      id: string;
    }>(
      `SELECT id, "revokedAt", "revokedReason", "replacedById" FROM sessions WHERE "userId" = $1 ORDER BY "createdAt"`,
      [user.id],
    );
    expect(sessions).toHaveLength(2);
    expect(sessions[0].revokedAt).not.toBeNull();
    expect(sessions[0].revokedReason).toBe('rotated');
    expect(sessions[0].replacedById).toBe(sessions[1].id);
    expect(sessions[1].revokedAt).toBeNull();
  });

  it('keeps the absolute expiry fixed while sliding the refresh window', async () => {
    const user = await createUser(tenantA.id);
    const first = await login(tenantA, user.username);
    await post('refresh', first.cookie);
    const rows = await q<{ absoluteExpiresAt: Date }>(
      `SELECT "absoluteExpiresAt" FROM sessions WHERE "userId" = $1`,
      [user.id],
    );
    expect(new Set(rows.map((r) => r.absoluteExpiresAt.getTime())).size).toBe(1);
  });

  it('revokes the whole chain and audits it when a replaced token is reused', async () => {
    const user = await createUser(tenantA.id);
    const first = await login(tenantA, user.username);
    const second = await post('refresh', first.cookie);
    const newest = cookieValue(second.headers['set-cookie'] as unknown as string[]);

    // The attacker replays the first (already replaced) token.
    expect((await post('refresh', first.cookie)).status).toBe(401);
    // The chain is dead: the legitimate newest token no longer works either.
    expect((await post('refresh', newest)).status).toBe(401);

    const live = await q(`SELECT id FROM sessions WHERE "userId" = $1 AND "revokedAt" IS NULL`, [
      user.id,
    ]);
    expect(live).toHaveLength(0);
    expect(await auditActions(user.id)).toContain('auth.refresh.reuse');
  });

  it('treats two parallel uses of one token as reuse: exactly one wins', async () => {
    const user = await createUser(tenantA.id);
    const { cookie } = await login(tenantA, user.username);
    const results = await Promise.all([post('refresh', cookie), post('refresh', cookie)]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses[0]).toBe(200);
    expect(statuses[1]).toBe(401);
  });

  it('requires the CSRF header on refresh, logout and logout-all', async () => {
    const user = await createUser(tenantA.id);
    const { cookie } = await login(tenantA, user.username);
    for (const path of ['refresh', 'logout', 'logout-all']) {
      const res = await post(path, cookie, false);
      expect(res.status, path).toBe(403);
    }
    // Nothing was revoked by the rejected requests.
    expect((await post('refresh', cookie)).status).toBe(200);
  });

  it('rejects a missing, malformed or unknown refresh cookie and clears it', async () => {
    expect((await post('refresh')).status).toBe(401);
    const res = await post('refresh', 'not-a-real-token');
    expect(res.status).toBe(401);
    expect((res.headers['set-cookie'] as unknown as string[]).join(';')).toMatch(
      new RegExp(`${COOKIE}=;`),
    );
  });

  it('rejects an expired refresh token (sliding limit)', async () => {
    const user = await createUser(tenantA.id);
    const { cookie } = await login(tenantA, user.username);
    await q(`UPDATE sessions SET "expiresAt" = now() - interval '1 second' WHERE "userId" = $1`, [
      user.id,
    ]);
    expect((await post('refresh', cookie)).status).toBe(401);
  });

  it('rejects a session past its absolute limit', async () => {
    const user = await createUser(tenantA.id);
    const { cookie } = await login(tenantA, user.username);
    await q(
      `UPDATE sessions SET "expiresAt" = now() - interval '1 second', "absoluteExpiresAt" = now() - interval '1 second' WHERE "userId" = $1`,
      [user.id],
    );
    expect((await post('refresh', cookie)).status).toBe(401);
  });

  it('applies the idle timeout only when the tenant configures one', async () => {
    const user = await createUser(tenantA.id);
    const { cookie } = await login(tenantA, user.username);
    await q(`UPDATE sessions SET "lastUsedAt" = now() - interval '2 hours' WHERE "userId" = $1`, [
      user.id,
    ]);

    // ACR-style tenant: no idle timeout, so a long gap is fine.
    const ok = await post('refresh', cookie);
    expect(ok.status).toBe(200);
    const next = cookieValue(ok.headers['set-cookie'] as unknown as string[]);

    await q(`UPDATE tenant_settings SET "idleTimeoutMinutes" = 30 WHERE "tenantId" = $1`, [
      tenantA.id,
    ]);
    try {
      await q(
        `UPDATE sessions SET "lastUsedAt" = now() - interval '2 hours' WHERE "userId" = $1 AND "revokedAt" IS NULL`,
        [user.id],
      );
      expect((await post('refresh', next)).status).toBe(401);
    } finally {
      await q(`UPDATE tenant_settings SET "idleTimeoutMinutes" = NULL WHERE "tenantId" = $1`, [
        tenantA.id,
      ]);
    }
  });
});

describe('logout', () => {
  it('revokes the session at once: the access token and refresh token both stop working', async () => {
    const user = await createUser(tenantA.id);
    const { accessToken, cookie } = await login(tenantA, user.username);
    expect((await me(accessToken)).status).toBe(200);

    const res = await post('logout', cookie);
    expect(res.status).toBe(204);
    expect((res.headers['set-cookie'] as unknown as string[]).join(';')).toMatch(
      new RegExp(`${COOKIE}=;`),
    );
    expect((await me(accessToken)).status).toBe(401);
    expect((await post('refresh', cookie)).status).toBe(401);
    expect(await auditActions(user.id)).toContain('auth.logout');
  });

  it('logs out without a cookie as a no-op', async () => {
    expect((await post('logout')).status).toBe(204);
  });

  it('logout-all ends every session of the user, and only that user', async () => {
    const user = await createUser(tenantA.id);
    const other = await createUser(tenantA.id);
    const one = await login(tenantA, user.username);
    const two = await login(tenantA, user.username);
    const bystander = await login(tenantA, other.username);

    expect((await post('logout-all', one.cookie)).status).toBe(204);

    expect((await me(one.accessToken)).status).toBe(401);
    expect((await me(two.accessToken)).status).toBe(401);
    expect((await post('refresh', two.cookie)).status).toBe(401);
    expect((await me(bystander.accessToken)).status).toBe(200);
    expect(await auditActions(user.id)).toContain('auth.logout_all');
  });
});

describe('rate limiting', () => {
  async function withApp(
    env: Record<string, string>,
    fn: (limited: INestApplication) => Promise<void>,
  ): Promise<void> {
    const previous = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
    Object.assign(process.env, env);
    const limited = await createApp();
    for (const [k, v] of Object.entries(previous)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    try {
      await fn(limited);
    } finally {
      await limited.close();
    }
  }

  it('limits sign-in per IP across different accounts', async () => {
    await withApp({ THROTTLE_LOGIN_LIMIT: '3' }, async (limited) => {
      const statuses: number[] = [];
      for (let i = 0; i < 5; i++) {
        const res = await request(limited.getHttpServer())
          .post('/api/v1/auth/login')
          .send({ firmCode: tenantA.firmCode, username: `ip-${i}.${suffix}`, password: 'x' });
        statuses.push(res.status);
      }
      expect(statuses).toEqual([401, 401, 401, 429, 429]);
    });
  });

  it('limits sign-in per account (Firm ID + username, any case) more tightly than per IP', async () => {
    await withApp({ THROTTLE_LOGIN_ACCOUNT_LIMIT: '2' }, async (limited) => {
      const attempt = (firmCode: string, username: string) =>
        request(limited.getHttpServer())
          .post('/api/v1/auth/login')
          .send({ firmCode, username, password: 'x' });
      const username = `acct.${suffix}`;
      expect((await attempt(tenantA.firmCode, username)).status).toBe(401);
      expect(
        (await attempt(` ${tenantA.firmCode.toLowerCase()}`, username.toUpperCase())).status,
      ).toBe(401);
      // Third try on the same account, whatever the case: blocked.
      expect((await attempt(tenantA.firmCode, username)).status).toBe(429);
      // Another account from the same IP still gets through to the normal check.
      expect((await attempt(tenantA.firmCode, `other.${username}`)).status).toBe(401);
    });
  });
});

describe('client IP behind a reverse proxy', () => {
  const failureIps = async (userId: string): Promise<string[]> =>
    (
      await q<{ ip: string }>(
        `SELECT host(ip) AS ip FROM audit_logs WHERE "userId" = $1 AND action = 'auth.login.failure'
         ORDER BY "createdAt"`,
        [userId],
      )
    ).map((r) => r.ip);

  it('ignores X-Forwarded-For without TRUST_PROXY (a client cannot choose its IP)', async () => {
    const user = await createUser(tenantA.id);
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '203.0.113.7')
      .send({ firmCode: tenantA.firmCode, username: user.username, password: 'nope' });
    const [ip] = await failureIps(user.id);
    expect(ip).not.toBe('203.0.113.7');
  });

  it('with TRUST_PROXY=1 uses the address Nginx saw (last X-Forwarded-For hop), not 127.0.0.1', async () => {
    const previous = process.env.TRUST_PROXY;
    process.env.TRUST_PROXY = '1';
    const proxied = await createApp();
    process.env.TRUST_PROXY = previous ?? '0';
    try {
      const user = await createUser(tenantA.id);
      // The client forged the first entry; Nginx appended the real address.
      await request(proxied.getHttpServer())
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', '198.51.100.66, 203.0.113.7')
        .send({ firmCode: tenantA.firmCode, username: user.username, password: 'nope' });
      expect(await failureIps(user.id)).toEqual(['203.0.113.7']);
    } finally {
      await proxied.close();
    }
  });
});
