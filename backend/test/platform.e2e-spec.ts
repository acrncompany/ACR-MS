import 'reflect-metadata';
import 'dotenv/config';
import { createHash, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { AppConfig } from '../src/core/config/app-config.js';
import { CSRF_HEADER_VALUE } from '../src/modules/auth/presentation/auth-http.js';
import {
  readSeedPlatformAdminConfig,
  seedPlatformAdmin,
} from '../src/core/database/seed/seed-platform-admin.js';
import { CreatePlatformAdminUseCase } from '../src/modules/platform/domain/platform-auth.use-cases.js';
import { POSITIONS, ROLES } from '../src/modules/tenant/domain/tenant-defaults.js';
import { deleteTenantsCompletely, TEST_PASSWORD } from './support/fixtures.js';

/**
 * The platform (super admin) API against the real database: separate host, tokens, cookie and
 * sessions; tenant provisioning in ONE transaction; owner invites; suspend / reactivate / cancel.
 */

const PLATFORM_ORIGIN = process.env.PLATFORM_ORIGIN ?? 'http://platform.localhost:4301';
const PLATFORM_HOST = new URL(PLATFORM_ORIGIN).host;
const APP_URL = process.env.APP_URL ?? 'http://localhost:4300';
const PLATFORM_COOKIE = process.env.PLATFORM_REFRESH_COOKIE_NAME ?? 'acrms_prt';
const OWNER_PASSWORD = 'Sturdy-Lantern-Quartz-42!';

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be set for the platform integration test`);
  return value;
}

const owner = new pg.Pool({ connectionString: env('MIGRATION_DATABASE_URL') });
const suffix = randomUUID().slice(0, 8);
const tenantIds: string[] = [];
const platformUserIds: string[] = [];
let app: INestApplication;
let adminEmail = '';
let adminToken = '';
let country: { isoCode: string; currencyCode: string; defaultTimezone: string };

const q = async <T extends pg.QueryResultRow>(sql: string, params: unknown[] = []): Promise<T[]> =>
  (await owner.query<T>(sql, params)).rows;

const server = () => app.getHttpServer() as Parameters<typeof request>[0];

const platform = {
  get: (path: string, token = adminToken) =>
    request(server())
      .get(`/platform-api/v1/${path}`)
      .set('Host', PLATFORM_HOST)
      .set('Authorization', `Bearer ${token}`),
  post: (path: string, body: object = {}, token = adminToken) =>
    request(server())
      .post(`/platform-api/v1/${path}`)
      .set('Host', PLATFORM_HOST)
      .set('Authorization', `Bearer ${token}`)
      .send(body),
  put: (path: string, body: object, token = adminToken) =>
    request(server())
      .put(`/platform-api/v1/${path}`)
      .set('Host', PLATFORM_HOST)
      .set('Authorization', `Bearer ${token}`)
      .send(body),
};

function platformCookie(res: request.Response): string {
  const all = (res.headers['set-cookie'] as unknown as string[] | undefined) ?? [];
  return all.find((c) => c.startsWith(`${PLATFORM_COOKIE}=`)) ?? '';
}

/** `login` = the username or the email: one "username" field accepts both. */
async function platformLogin(login: string, password = TEST_PASSWORD) {
  const res = await request(server())
    .post('/platform-api/v1/auth/login')
    .set('Host', PLATFORM_HOST)
    .send({ username: login, password });
  const setCookie = platformCookie(res);
  return {
    res,
    token: (res.body as { accessToken?: string }).accessToken ?? '',
    cookie: setCookie.split(';')[0]!.slice(PLATFORM_COOKIE.length + 1),
    setCookie,
  };
}

const platformRefresh = (cookie: string, csrf = true) => {
  const req = request(server())
    .post('/platform-api/v1/auth/refresh')
    .set('Host', PLATFORM_HOST)
    .set('Cookie', `${PLATFORM_COOKIE}=${cookie}`);
  return csrf ? req.set('X-Requested-With', CSRF_HEADER_VALUE) : req;
};

/** Public tenant auth endpoints (one domain for every firm: no host, no Firm ID). */
const tenantPost = (path: string, body: object) =>
  request(server())
    .post(`/api/v1/auth/${path}`)
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send(body);

const tenantLogin = (firmCode: string, username: string, password = OWNER_PASSWORD) =>
  request(server()).post('/api/v1/auth/login').send({ firmCode, username, password });

/** One Firm ID per label and test run: label letters + 6 random hex characters, upper case. */
const RUN = randomUUID().replaceAll('-', '').slice(0, 6).toUpperCase();
const firmCodeFor = (label: string) =>
  `${label
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4)}${RUN}`;
const ownerUsername = (label: string) => `owner.${label}`;

const tenantMe = (token: string) =>
  request(server()).get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`);

const platformUsername = (label: string) => `${label}.${suffix}`;

async function createPlatformAdmin(label: string): Promise<string> {
  const email = `${label}-${suffix}@platform.test`;
  const { id } = await app.get(CreatePlatformAdminUseCase).execute({
    name: 'Platform Tester',
    username: platformUsername(label),
    email,
    password: TEST_PASSWORD,
  });
  platformUserIds.push(id);
  return email;
}

function tenantBody(label: string, overrides: Record<string, unknown> = {}) {
  return {
    name: `Tenant ${label}`,
    legalName: `Tenant ${label} Private Limited`,
    firmCode: firmCodeFor(label),
    employeeCodePrefix: 'PTX',
    status: 'ACTIVE',
    countryCode: country.isoCode,
    currencyCode: country.currencyCode,
    timeZone: country.defaultTimezone,
    dateFormat: 'dd/MM/yyyy',
    fyStartMonth: 4,
    enabledModules: ['dashboard', 'clients', 'worksheet'],
    defaultLocale: 'en',
    idleTimeoutMinutes: null,
    branch: { code: 'MAIN', name: 'Main branch' },
    owner: {
      name: 'Owner Person',
      username: ownerUsername(label),
      email: `owner-${label}-${suffix}@pt.test`,
    },
    ...overrides,
  };
}

interface Created {
  tenantId: string;
  firmCode: string;
  ownerUserId: string;
  ownerUsername: string;
  invite: { url: string; expiresAt: string };
}

async function createTenant(label: string, overrides: Record<string, unknown> = {}) {
  const res = await platform.post('tenants', tenantBody(label, overrides));
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const created = res.body as Created;
  tenantIds.push(created.tenantId);
  return { ...created, token: created.invite.url.split('#')[1]! };
}

async function acceptAndLogin(firmCode: string, token: string, username: string) {
  expect((await tenantPost('invite/accept', { token, password: OWNER_PASSWORD })).status).toBe(204);
  const res = await tenantLogin(firmCode, username);
  expect(res.status).toBe(200);
  return (res.body as { accessToken: string }).accessToken;
}

beforeAll(async () => {
  process.env.THROTTLE_LOGIN_LIMIT = '1000';
  process.env.THROTTLE_REFRESH_LIMIT = '1000';
  process.env.THROTTLE_DEFAULT_LIMIT = '1000';
  const rows = await q<typeof country>(
    `SELECT "isoCode", "currencyCode", "defaultTimezone" FROM countries ORDER BY "isoCode" LIMIT 1`,
  );
  if (!rows[0]) throw new Error('Run the reference seed first: no countries exist');
  country = rows[0];
  // Test-only trigger: makes provisioning fail at its LAST step for owners named fail-*.
  await owner.query(`
    CREATE OR REPLACE FUNCTION test_fail_invite() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.email LIKE 'fail-%' THEN RAISE EXCEPTION 'forced provisioning failure'; END IF;
      RETURN NEW;
    END $$`);
  await owner.query(`DROP TRIGGER IF EXISTS test_fail_invite ON tenant_invites`);
  await owner.query(`CREATE TRIGGER test_fail_invite BEFORE INSERT ON tenant_invites
    FOR EACH ROW EXECUTE FUNCTION test_fail_invite()`);

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication();
  configureApp(app, app.get(AppConfig));
  await app.init();

  adminEmail = await createPlatformAdmin('admin');
  adminToken = (await platformLogin(adminEmail)).token;
});

afterAll(async () => {
  await app?.close();
  await owner.query(`DROP TRIGGER IF EXISTS test_fail_invite ON tenant_invites`);
  await owner.query(`DROP FUNCTION IF EXISTS test_fail_invite()`);
  await deleteTenantsCompletely(owner, tenantIds, platformUserIds);
  await owner.end();
});

describe('platform admin bootstrap (CLI use case)', () => {
  it('refuses a weak password, a bad username and a duplicate username or email', async () => {
    const createAdmin = app.get(CreatePlatformAdminUseCase);
    await expect(
      createAdmin.execute({
        name: 'Weak',
        username: `weak.${suffix}`,
        email: `weak-${suffix}@platform.test`,
        password: 'short',
      }),
    ).rejects.toThrow(/not strong enough/);
    await expect(
      createAdmin.execute({
        name: 'At sign',
        username: `at@${suffix}`,
        password: TEST_PASSWORD,
      }),
    ).rejects.toThrow(/Username/);
    await expect(
      createAdmin.execute({
        name: 'Again',
        username: `again.${suffix}`,
        email: adminEmail,
        password: TEST_PASSWORD,
      }),
    ).rejects.toThrow(/already exists/);
    await expect(
      createAdmin.execute({
        name: 'Again',
        username: platformUsername('admin'),
        password: TEST_PASSWORD,
      }),
    ).rejects.toThrow(/already exists/);
    const audit = await q(
      `SELECT 1 FROM platform_audit_logs WHERE action = 'platform.user.create' AND "targetId" = $1`,
      [platformUserIds[0]],
    );
    expect(audit).toHaveLength(1);
  });
});

describe('seeded platform admin (TESTING MODE, SEED_PLATFORM_ADMIN)', () => {
  it('is off unless SEED_PLATFORM_ADMIN=true, and refuses admin@123 under the strict policy', () => {
    expect(readSeedPlatformAdminConfig({})).toBeNull();
    expect(readSeedPlatformAdminConfig({ SEED_PLATFORM_ADMIN: 'false' })).toBeNull();
    expect(() => readSeedPlatformAdminConfig({ SEED_PLATFORM_ADMIN: 'true' }, 'strict')).toThrow(
      /PASSWORD_POLICY=strict/,
    );
    expect(readSeedPlatformAdminConfig({ SEED_PLATFORM_ADMIN: 'true' }, 'relaxed')).toEqual({
      username: 'admin',
      password: 'admin@123',
      name: 'Administrator',
    });
    expect(() =>
      readSeedPlatformAdminConfig(
        { SEED_PLATFORM_ADMIN: 'true', SEED_PLATFORM_ADMIN_USERNAME: 'a@b' },
        'relaxed',
      ),
    ).toThrow(/USERNAME/);
  });

  it('upserts idempotently: creates, then resets the password and revokes sessions', async () => {
    const username = `seed.${suffix}`;
    const config = readSeedPlatformAdminConfig(
      {
        SEED_PLATFORM_ADMIN: 'true',
        SEED_PLATFORM_ADMIN_USERNAME: username.toUpperCase(),
        SEED_PLATFORM_ADMIN_PASSWORD: 'admin@123',
        SEED_PLATFORM_ADMIN_NAME: 'Seed Admin',
      },
      'relaxed',
    )!;
    const first = await seedPlatformAdmin(env('MIGRATION_DATABASE_URL'), config);
    expect(first).toMatchObject({ username, created: true });
    const [row] = await q<{ id: string; mustChangePassword: boolean; email: string | null }>(
      `SELECT id, "mustChangePassword", email FROM platform_users WHERE username = $1`,
      [username],
    );
    platformUserIds.push(row!.id);
    expect(row).toMatchObject({ mustChangePassword: false, email: null });

    const session = await platformLogin(username, 'admin@123');
    expect(session.res.status).toBe(200);

    const again = await seedPlatformAdmin(env('MIGRATION_DATABASE_URL'), {
      ...config,
      password: 'changed@456',
    });
    expect(again).toMatchObject({ created: false, revokedSessions: 1 });
    expect(await q(`SELECT 1 FROM platform_users WHERE username = $1`, [username])).toHaveLength(1);
    expect((await platformLogin(username, 'admin@123')).res.status).toBe(401);
    expect((await platformRefresh(session.cookie)).status).toBe(401);
    expect((await platformLogin(username, 'changed@456')).res.status).toBe(200);
    const audit = await q(
      `SELECT 1 FROM platform_audit_logs WHERE action = 'platform.user.seed' AND "targetId" = $1`,
      [row!.id],
    );
    expect(audit).toHaveLength(2);
  });
});

describe('platform auth', () => {
  it('signs in on the platform host with its own httpOnly cookie on its own path', async () => {
    const { res, setCookie, cookie } = await platformLogin(adminEmail);
    expect(res.status).toBe(200);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Strict/i);
    expect(setCookie).toMatch(/Path=\/platform-api\/v1\/auth/);
    const hash = createHash('sha256').update(cookie).digest('hex');
    const stored = await q(`SELECT 1 FROM platform_sessions WHERE "refreshTokenHash" = $1`, [hash]);
    expect(stored).toHaveLength(1);
    const raw = await q(`SELECT 1 FROM platform_sessions WHERE "refreshTokenHash" = $1`, [cookie]);
    expect(raw).toHaveLength(0);
  });

  it('takes the username (any case) or the email in the one username field; email optional', async () => {
    const byUsername = await platformLogin(platformUsername('admin').toUpperCase());
    expect(byUsername.res.status).toBe(200);
    expect((byUsername.res.body as { user: { username: string } }).user.username).toBe(
      platformUsername('admin'),
    );
    expect((await platformLogin(adminEmail.toUpperCase())).res.status).toBe(200);

    const { id } = await app.get(CreatePlatformAdminUseCase).execute({
      name: 'No Email',
      username: `noemail.${suffix}`,
      email: null,
      password: TEST_PASSWORD,
    });
    platformUserIds.push(id);
    const noEmail = await platformLogin(`noemail.${suffix}`);
    expect(noEmail.res.status).toBe(200);
    expect((noEmail.res.body as { user: { email: string | null } }).user.email).toBeNull();

    // The old body ({ email }) is refused by the strict DTO.
    const old = await request(server())
      .post('/platform-api/v1/auth/login')
      .set('Host', PLATFORM_HOST)
      .send({ email: adminEmail, password: TEST_PASSWORD });
    expect(old.status).toBe(400);
  });

  it('follows PASSWORD_POLICY: strict refuses admin@123, relaxed (testing) accepts it', async () => {
    const previous = process.env.PASSWORD_POLICY;
    const policies = async () => [
      (await request(server()).get('/platform-api/v1/auth/password-policy').set('Host', PLATFORM_HOST))
        .body as { mode: string; minLength: number },
      (await request(server()).get('/api/v1/auth/password-policy')).body as {
        mode: string;
        minLength: number;
      },
    ];
    const createWith = (label: string) =>
      app.get(CreatePlatformAdminUseCase).execute({
        name: 'Policy Tester',
        username: platformUsername(label),
        password: 'admin@123',
      });
    try {
      process.env.PASSWORD_POLICY = 'strict';
      for (const policy of await policies()) {
        expect(policy).toMatchObject({ mode: 'strict', minLength: 12 });
      }
      await expect(createWith('strict')).rejects.toThrow(/not strong enough/);

      process.env.PASSWORD_POLICY = 'relaxed';
      for (const policy of await policies()) {
        expect(policy).toMatchObject({ mode: 'relaxed', minLength: 6 });
      }
      const { id } = await createWith('relaxed');
      platformUserIds.push(id);
      expect((await platformLogin(platformUsername('relaxed'), 'admin@123')).res.status).toBe(200);
      await expect(
        app.get(CreatePlatformAdminUseCase).execute({
          name: 'Too Short',
          username: platformUsername('short'),
          password: '12345',
        }),
      ).rejects.toThrow(/at least 6 characters/);
    } finally {
      if (previous === undefined) delete process.env.PASSWORD_POLICY;
      else process.env.PASSWORD_POLICY = previous;
    }
  });

  it('exists only for PLATFORM_ORIGIN: another Host or a foreign Origin gets 404', async () => {
    const attempt = (headers: Record<string, string>) => {
      const req = request(server()).post('/platform-api/v1/auth/login');
      for (const [name, value] of Object.entries(headers)) req.set(name, value);
      return req.send({ username: adminEmail, password: TEST_PASSWORD });
    };
    expect((await attempt({ Host: new URL(APP_URL).host })).status).toBe(404);
    expect((await attempt({ Host: 'platform.localhost' })).status).toBe(404); // port missing
    // X-Forwarded-Host is never trusted.
    expect(
      (await attempt({ Host: new URL(APP_URL).host, 'X-Forwarded-Host': PLATFORM_HOST })).status,
    ).toBe(404);
    expect((await attempt({ Host: PLATFORM_HOST, Origin: APP_URL })).status).toBe(404);
    expect((await attempt({ Host: PLATFORM_HOST, Origin: PLATFORM_ORIGIN })).status).toBe(200);
    expect((await attempt({ Host: PLATFORM_HOST })).status).toBe(200);
  });

  it('gives one generic error for a wrong password and an unknown email, and locks after 5', async () => {
    const email = await createPlatformAdmin('lock');
    const unknown = await platformLogin(`nobody-${suffix}@platform.test`);
    expect(unknown.res.status).toBe(401);
    for (let i = 0; i < 5; i++) {
      const wrong = await platformLogin(email, 'Wrong-Password-123!');
      expect(wrong.res.status).toBe(401);
      expect((wrong.res.body as { message: string }).message).toBe(
        (unknown.res.body as { message: string }).message,
      );
    }
    expect((await platformLogin(email)).res.status).toBe(401);
    const actions = await q<{ action: string }>(
      `SELECT action FROM platform_audit_logs WHERE "actorId" = $1`,
      [platformUserIds.at(-1)],
    );
    expect(actions.map((a) => a.action)).toContain('platform.auth.login.lockout');
  });

  it('rotates the refresh token, needs the CSRF header, and revokes the chain on reuse', async () => {
    const first = await platformLogin(adminEmail);
    expect((await platformRefresh(first.cookie, false)).status).toBe(403);
    const second = await platformRefresh(first.cookie);
    expect(second.status).toBe(200);
    const next = platformCookie(second)
      .split(';')[0]!
      .slice(PLATFORM_COOKIE.length + 1);
    expect(next).not.toBe(first.cookie);
    // Replaying the old token revokes the whole chain, including the new session.
    expect((await platformRefresh(first.cookie)).status).toBe(401);
    expect((await platformRefresh(next)).status).toBe(401);
    const reuse = await q(
      `SELECT 1 FROM platform_audit_logs WHERE action = 'platform.auth.refresh.reuse' AND "actorId" = $1`,
      [platformUserIds[0]],
    );
    expect(reuse.length).toBeGreaterThan(0);
  });

  it('forces a password change before anything else', async () => {
    const email = await createPlatformAdmin('forced');
    await owner.query(`UPDATE platform_users SET "mustChangePassword" = true WHERE email = $1`, [
      email,
    ]);
    const { token } = await platformLogin(email);
    const blocked = await platform.get('tenants', token);
    expect(blocked.status).toBe(403);
    expect((blocked.body as { code: string }).code).toBe('PASSWORD_CHANGE_REQUIRED');
    expect((await platform.get('auth/me', token)).status).toBe(200);
    const changed = await platform.post(
      'auth/change-password',
      { currentPassword: TEST_PASSWORD, newPassword: 'Another-Strong-Secret-77?' },
      token,
    );
    expect(changed.status).toBe(204);
    expect((await platform.get('tenants', token)).status).toBe(200);
  });
});

describe('tenant provisioning', () => {
  it('creates the tenant, its defaults, the owner and a 72h invite in one go, and audits both sides', async () => {
    const created = await createTenant('a');
    expect(created.invite.url).toMatch(
      new RegExp(`^${APP_URL.replace(/[.]/g, '\\.')}/accept-invite#[A-Za-z0-9_-]{40,}$`),
    );
    const { tenantId } = created;
    const [tenant] = await q<{ status: string; legalName: string }>(
      `SELECT status, "legalName" FROM tenants WHERE id = $1`,
      [tenantId],
    );
    expect(tenant).toEqual({ status: 'ACTIVE', legalName: 'Tenant a Private Limited' });
    const count = async (table: string) =>
      Number(
        (
          await q<{ n: string }>(`SELECT count(*) AS n FROM ${table} WHERE "tenantId" = $1`, [
            tenantId,
          ])
        )[0]!.n,
      );
    expect(await count('roles')).toBe(ROLES.length);
    expect(await count('org_positions')).toBe(POSITIONS.length);
    expect(await count('role_permissions')).toBeGreaterThan(0);
    expect(await count('organisation_types')).toBeGreaterThan(0);
    expect(await count('compliance_laws')).toBeGreaterThan(0);
    expect(await count('branches')).toBe(1);
    expect(await count('companies')).toBe(1);
    expect(await count('tenant_settings')).toBe(1);
    expect(await count('code_sequences')).toBeGreaterThanOrEqual(2);
    // The people code prefix is a tenant column (not a code format); the Firm ID is stored upper case.
    const [codes] = await q<{ firmCode: string; employeeCodePrefix: string }>(
      `SELECT "firmCode", "employeeCodePrefix" FROM tenants WHERE id = $1`,
      [tenantId],
    );
    expect(codes).toEqual({ firmCode: firmCodeFor('a'), employeeCodePrefix: 'PTX' });
    expect(created.firmCode).toBe(firmCodeFor('a'));
    expect(await count('code_formats')).toBe(0);

    // The owner signs in with a username and has no People record (no code issued yet).
    const [ownerRow] = await q<{
      passwordHash: string | null;
      username: string;
      employeeId: string | null;
      position: string;
    }>(
      `SELECT u."passwordHash", u.username, u."employeeId", p.code AS position
       FROM users u JOIN org_positions p ON p.id = u."positionId" WHERE u.id = $1`,
      [created.ownerUserId],
    );
    expect(ownerRow).toEqual({
      passwordHash: null,
      username: ownerUsername('a'),
      employeeId: null,
      position: 'BOARD',
    });
    expect(created.ownerUsername).toBe(ownerUsername('a'));

    const [invite] = await q<{ tokenHash: string; hours: number }>(
      `SELECT "tokenHash", round(extract(epoch FROM ("expiresAt" - "createdAt")) / 3600) AS hours
       FROM tenant_invites WHERE "tenantId" = $1`,
      [tenantId],
    );
    expect(invite?.tokenHash).toBe(createHash('sha256').update(created.token).digest('hex'));
    expect(Number(invite?.hours)).toBe(72);

    const platformAudit = await q<{ after: Record<string, unknown> }>(
      `SELECT "after" FROM platform_audit_logs WHERE action = 'platform.tenant.create' AND "tenantId" = $1`,
      [tenantId],
    );
    expect(platformAudit).toHaveLength(1);
    expect(JSON.stringify(platformAudit[0]!.after)).not.toContain(created.token);
    const tenantAudit = await q(
      `SELECT 1 FROM audit_logs WHERE action = 'tenant.provisioned' AND "tenantId" = $1`,
      [tenantId],
    );
    expect(tenantAudit).toHaveLength(1);
  });

  it('refuses invalid and taken Firm IDs (any case) and invalid owner usernames', async () => {
    for (const firmCode of ['AB', 'A-B1', 'BAD CODE', 'X'.repeat(13)]) {
      const res = await platform.post('tenants', tenantBody('bad', { firmCode }));
      expect(res.status, firmCode).toBe(400);
    }
    const taken = await platform.post('tenants', tenantBody('a'));
    expect(taken.status).toBe(409);
    const lowerTaken = await platform.post(
      'tenants',
      tenantBody('a', { firmCode: firmCodeFor('a').toLowerCase() }),
    );
    expect(lowerTaken.status).toBe(409);
    expect(lowerTaken.body.code).toBe('FIRM_CODE_TAKEN');
    const available = await platform.get(
      `tenants/firm-code-available?firmCode=${firmCodeFor('a').toLowerCase()}`,
    );
    expect(available.body).toEqual({
      available: false,
      problems: ['this Firm ID is already taken'],
    });
    const free = await platform.get(`tenants/firm-code-available?firmCode=${firmCodeFor('free')}`);
    expect(free.body).toEqual({ available: true, problems: [] });
    // A code-like owner username, or none, is refused.
    for (const username of ['acr-0001', '', 'x']) {
      const res = await platform.post(
        'tenants',
        tenantBody('usr', { owner: { name: 'Owner', username, email: null } }),
      );
      expect(res.status, username).toBe(400);
    }
    // The old slug field is unknown now.
    expect((await platform.post('tenants', { ...tenantBody('old'), slug: 'old-one' })).status).toBe(
      400,
    );
  });

  it('rejects tenantId and unknown keys in the body', async () => {
    const res = await platform.post('tenants', { ...tenantBody('keys'), tenantId: randomUUID() });
    expect(res.status).toBe(400);
  });

  it('leaves no partial rows when provisioning fails', async () => {
    const firmCode = firmCodeFor('fail');
    const email = `fail-${suffix}@pt.test`;
    const res = await platform.post(
      'tenants',
      tenantBody('fail', { owner: { name: 'Fail Owner', username: 'fail.owner', email } }),
    );
    expect(res.status).toBe(500);
    expect(await q(`SELECT 1 FROM tenants WHERE "firmCode" = $1`, [firmCode])).toHaveLength(0);
    expect(await q(`SELECT 1 FROM users WHERE email = $1`, [email])).toHaveLength(0);
    expect(
      await q(`SELECT 1 FROM platform_audit_logs WHERE "after"->>'firmCode' = $1`, [firmCode]),
    ).toHaveLength(0);
    const orphans = await q(
      `SELECT 1 FROM roles r WHERE NOT EXISTS (SELECT 1 FROM tenants t WHERE t.id = r."tenantId")`,
    );
    expect(orphans).toHaveLength(0);
  });
});

describe('token separation', () => {
  it('rejects a tenant token on the platform API and a platform token on the tenant API', async () => {
    const created = await createTenant('tok');
    const tenantToken = await acceptAndLogin(
      created.firmCode,
      created.token,
      created.ownerUsername,
    );

    const tenantOnPlatform = await platform.get('tenants', tenantToken);
    expect(tenantOnPlatform.status).toBe(401);

    const platformOnTenant = await tenantMe(adminToken);
    expect(platformOnTenant.status).toBe(401);

    // And the real owners of each token still work.
    expect((await platform.get('tenants', adminToken)).status).toBe(200);
    expect((await tenantMe(tenantToken)).status).toBe(200);
  });
});

describe('owner invite', () => {
  it('shows who it is for, refuses a weak password, and works once', async () => {
    const created = await createTenant('inv');
    const email = `owner-inv-${suffix}@pt.test`;
    const inspect = await tenantPost('invite/inspect', { token: created.token });
    expect(inspect.status).toBe(200);
    // It also tells the owner the Firm ID to type at sign-in.
    expect(inspect.body).toEqual({
      email,
      name: 'Owner Person',
      tenantName: 'Tenant inv',
      firmCode: firmCodeFor('inv'),
      username: ownerUsername('inv'),
      expiresAt: expect.any(String),
    });
    expect(
      (await tenantPost('invite/accept', { token: created.token, password: 'weak' })).status,
    ).toBe(400);
    // The owner cannot sign in before accepting.
    const early = await tenantLogin(created.firmCode, created.ownerUsername);
    expect(early.status).toBe(401);

    await acceptAndLogin(created.firmCode, created.token, created.ownerUsername);
    // The email is not a sign-in name.
    expect((await tenantLogin(created.firmCode, email)).status).toBe(401);
    const again = await tenantPost('invite/accept', {
      token: created.token,
      password: OWNER_PASSWORD,
    });
    expect(again.status).toBe(404);
    // Resending after the owner chose a password is refused.
    expect((await platform.post(`tenants/${created.tenantId}/invite`)).status).toBe(409);
  });

  it('is bound to its tenant, expires, and a resend revokes the previous link', async () => {
    const created = await createTenant('rsd');
    const other = await createTenant('oth');
    // The token alone names its tenant; an unknown token finds nothing.
    expect((await tenantPost('invite/inspect', { token: created.token })).body).toMatchObject({
      firmCode: created.firmCode,
    });
    expect((await tenantPost('invite/inspect', { token: other.token })).body).toMatchObject({
      firmCode: other.firmCode,
    });
    expect((await tenantPost('invite/inspect', { token: 'A'.repeat(43) })).status).toBe(404);

    const resent = await platform.post(`tenants/${created.tenantId}/invite`);
    expect(resent.status).toBe(201);
    const newToken = (resent.body as { invite: { url: string } }).invite.url.split('#')[1]!;
    expect((await tenantPost('invite/inspect', { token: created.token })).status).toBe(404);
    expect((await tenantPost('invite/inspect', { token: newToken })).status).toBe(200);

    await owner.query(
      `UPDATE tenant_invites SET "createdAt" = now() - interval '4 days', "expiresAt" = now() - interval '1 day'
       WHERE "tenantId" = $1 AND "revokedAt" IS NULL`,
      [created.tenantId],
    );
    expect((await tenantPost('invite/inspect', { token: newToken })).status).toBe(404);
  });
});

describe('tenant status', () => {
  it('suspend needs a reason, blocks sign-in and revokes sessions; reactivate restores it', async () => {
    const created = await createTenant('sus');
    const username = created.ownerUsername;
    const token = await acceptAndLogin(created.firmCode, created.token, username);

    expect((await platform.post(`tenants/${created.tenantId}/suspend`, {})).status).toBe(400);
    const suspended = await platform.post(`tenants/${created.tenantId}/suspend`, {
      reason: 'Unpaid invoice',
    });
    expect(suspended.status).toBe(200);
    expect(suspended.body).toMatchObject({ from: 'ACTIVE', to: 'SUSPENDED' });
    expect((suspended.body as { revokedSessions: number }).revokedSessions).toBeGreaterThan(0);

    expect((await tenantMe(token)).status).toBe(401);
    expect((await tenantLogin(created.firmCode, username)).status).toBe(401);
    const live = await q(`SELECT 1 FROM sessions WHERE "tenantId" = $1 AND "revokedAt" IS NULL`, [
      created.tenantId,
    ]);
    expect(live).toHaveLength(0);

    // Suspending twice is not a valid change.
    expect(
      (await platform.post(`tenants/${created.tenantId}/suspend`, { reason: 'Again please' }))
        .status,
    ).toBe(409);
    expect(
      (await platform.post(`tenants/${created.tenantId}/reactivate`, { reason: 'Paid now' }))
        .status,
    ).toBe(200);
    expect((await tenantLogin(created.firmCode, username)).status).toBe(200);

    expect(
      (await platform.post(`tenants/${created.tenantId}/cancel`, { reason: 'Customer left' }))
        .status,
    ).toBe(200);
    expect((await tenantLogin(created.firmCode, username)).status).toBe(401);

    const actions = await q<{ action: string; reason: string | null }>(
      `SELECT action, reason FROM platform_audit_logs WHERE "tenantId" = $1 ORDER BY "createdAt", id`,
      [created.tenantId],
    );
    expect(actions.map((a) => a.action)).toEqual([
      'platform.tenant.create',
      'platform.tenant.suspend',
      'platform.tenant.reactivate',
      'platform.tenant.cancel',
    ]);
    expect(actions[1]!.reason).toBe('Unpaid invoice');
  });

  it('lets a TRIAL tenant sign in until the trial ends', async () => {
    const trialEndsAt = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const noEnd = await platform.post('tenants', tenantBody('trx', { status: 'TRIAL' }));
    expect(noEnd.status).toBe(400);
    const created = await createTenant('tri', { status: 'TRIAL', trialEndsAt });
    const username = created.ownerUsername;
    await acceptAndLogin(created.firmCode, created.token, username);
    await owner.query(
      `UPDATE tenants SET "trialEndsAt" = now() - interval '1 minute' WHERE id = $1`,
      [created.tenantId],
    );
    expect((await tenantLogin(created.firmCode, username)).status).toBe(401);
  });
});

describe('tenant list, detail and settings', () => {
  it('lists with search and status, shows details, and audits a settings change', async () => {
    const created = await createTenant('lst');
    const list = await platform.get(
      `tenants?search=${firmCodeFor('lst').toLowerCase()}&status=ACTIVE`,
    );
    expect(list.status).toBe(200);
    expect(list.body).toMatchObject({ total: 1, page: 1 });
    expect((list.body as { rows: { id: string; userCount: number }[] }).rows[0]).toMatchObject({
      id: created.tenantId,
      firmCode: created.firmCode,
      userCount: 1,
    });

    const detail = await platform.get(`tenants/${created.tenantId}`);
    expect(detail.status).toBe(200);
    expect(detail.body).toMatchObject({
      firmCode: created.firmCode,
      employeeCodePrefix: 'PTX',
      employeeCodePrefixLocked: false,
      counts: { users: 1, branches: 1 },
      owner: { hasPassword: false },
    });

    const { body } = detail as { body: Record<string, unknown> };
    const settings = Object.fromEntries(
      Object.entries(body).filter(
        ([key]) =>
          ![
            'id',
            'version',
            'firmCode',
            'employeeCodePrefixLocked',
            'status',
            'countryCode',
            'currencyCode',
            'createdAt',
            'updatedAt',
            'plan',
            'counts',
            'owner',
            'latestInvite',
          ].includes(key),
      ),
    );
    expect(body.version).toBe(1);
    // Without a version the change is refused (optimistic lock is mandatory).
    expect(
      (await platform.put(`tenants/${created.tenantId}/settings`, { ...settings, name: 'X' }))
        .status,
    ).toBe(400);
    const updated = await platform.put(`tenants/${created.tenantId}/settings`, {
      ...settings,
      version: 1,
      name: 'Renamed tenant',
      idleTimeoutMinutes: 45,
    });
    expect(updated.status, JSON.stringify(updated.body)).toBe(200);
    expect(updated.body).toMatchObject({
      name: 'Renamed tenant',
      idleTimeoutMinutes: 45,
      version: 2,
    });
    const [audit] = await q<{ before: { name: string }; after: { name: string } }>(
      `SELECT "before", "after" FROM platform_audit_logs WHERE action = 'platform.tenant.update' AND "tenantId" = $1`,
      [created.tenantId],
    );
    expect(audit?.before.name).toBe('Tenant lst');
    expect(audit?.after.name).toBe('Renamed tenant');

    const auditTab = await platform.get(`tenants/${created.tenantId}/audit`);
    expect((auditTab.body as { total: number }).total).toBe(2);
    expect((await platform.get(`tenants/${randomUUID()}`)).status).toBe(404);
  });
});

describe('settings optimistic lock', () => {
  it('refuses a second save made from the same loaded version (409 STALE_TENANT), writing nothing', async () => {
    const created = await createTenant('lck');
    const detail = (await platform.get(`tenants/${created.tenantId}`)).body as Record<
      string,
      unknown
    >;
    const editable = Object.fromEntries(
      Object.entries(detail).filter(
        ([key]) =>
          ![
            'id',
            'version',
            'firmCode',
            'employeeCodePrefixLocked',
            'status',
            'countryCode',
            'currencyCode',
            'createdAt',
            'updatedAt',
            'plan',
            'counts',
            'owner',
            'latestInvite',
          ].includes(key),
      ),
    );
    const version = detail.version as number;

    // Two admins loaded version 1. The first one saves; the second save must not overwrite it,
    // even when it changes only a tenant_settings field.
    const first = await platform.put(`tenants/${created.tenantId}/settings`, {
      ...editable,
      version,
      name: 'Saved by admin one',
    });
    expect(first.status).toBe(200);
    const second = await platform.put(`tenants/${created.tenantId}/settings`, {
      ...editable,
      version,
      idleTimeoutMinutes: 10,
    });
    expect(second.status).toBe(409);
    expect((second.body as { code: string }).code).toBe('STALE_TENANT');

    const [row] = await q<{ name: string; version: number }>(
      `SELECT name, version FROM tenants WHERE id = $1`,
      [created.tenantId],
    );
    expect(row).toEqual({ name: 'Saved by admin one', version: version + 1 });
    const [settings] = await q<{ idleTimeoutMinutes: number | null }>(
      `SELECT "idleTimeoutMinutes" FROM tenant_settings WHERE "tenantId" = $1`,
      [created.tenantId],
    );
    expect(settings!.idleTimeoutMinutes).toBeNull();
    const updates = await q(
      `SELECT 1 FROM platform_audit_logs WHERE action = 'platform.tenant.update' AND "tenantId" = $1`,
      [created.tenantId],
    );
    expect(updates).toHaveLength(1);

    // Reloading gives the new version, and the change then goes through.
    const retry = await platform.put(`tenants/${created.tenantId}/settings`, {
      ...editable,
      name: 'Saved by admin one',
      version: version + 1,
      idleTimeoutMinutes: 10,
    });
    expect(retry.status).toBe(200);
    expect(retry.body).toMatchObject({ idleTimeoutMinutes: 10, version: version + 2 });
  });
});

describe('employee code prefix', () => {
  it('is editable until the tenant issues its first people code, then locked (409)', async () => {
    // An owner without an email works too: the email is optional contact data.
    const created = await createTenant('pfx', {
      owner: { name: 'No Mail Owner', username: ownerUsername('pfx') },
    });
    const [invite] = await q<{ email: string | null }>(
      `SELECT email FROM tenant_invites WHERE "tenantId" = $1`,
      [created.tenantId],
    );
    expect(invite!.email).toBeNull();
    expect((await tenantPost('invite/inspect', { token: created.token })).body.email).toBeNull();

    const load = async () => {
      const detail = (await platform.get(`tenants/${created.tenantId}`)).body as Record<
        string,
        unknown
      >;
      const editable = Object.fromEntries(
        Object.entries(detail).filter(
          ([key]) =>
            ![
              'id',
              'version',
              'firmCode',
              'employeeCodePrefixLocked',
              'status',
              'countryCode',
              'currencyCode',
              'createdAt',
              'updatedAt',
              'plan',
              'counts',
              'owner',
              'latestInvite',
            ].includes(key),
        ),
      );
      return { detail, editable };
    };

    let { detail, editable } = await load();
    const changed = await platform.put(`tenants/${created.tenantId}/settings`, {
      ...editable,
      version: detail.version,
      employeeCodePrefix: 'newp',
    });
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    expect(changed.body).toMatchObject({ employeeCodePrefix: 'NEWP' });

    // The first people code is issued (the counter moves; the code is never reused).
    await owner.query(
      `UPDATE code_sequences SET "lastValue" = 1 WHERE "tenantId" = $1 AND kind = 'hrPerson'`,
      [created.tenantId],
    );
    ({ detail, editable } = await load());
    expect(detail.employeeCodePrefixLocked).toBe(true);
    const locked = await platform.put(`tenants/${created.tenantId}/settings`, {
      ...editable,
      version: detail.version,
      employeeCodePrefix: 'LATE',
    });
    expect(locked.status).toBe(409);
    expect(locked.body.code).toBe('CODE_PREFIX_LOCKED');
    // Other settings still save with the same prefix.
    const other = await platform.put(`tenants/${created.tenantId}/settings`, {
      ...editable,
      version: detail.version,
      name: 'Still editable',
    });
    expect(other.status).toBe(200);
  });
});

describe('platform-wide audit list', () => {
  interface AuditView {
    action: string;
    actor: { id: string } | null;
    tenant: { id: string; name: string; firmCode: string } | null;
  }

  it('lists every platform action newest first, filtered by tenant, admin and action', async () => {
    const a = await createTenant('aud1');
    const b = await createTenant('aud2');
    expect(
      (await platform.post(`tenants/${a.tenantId}/suspend`, { reason: 'Audit list test' })).status,
    ).toBe(200);
    const me = (await platform.get('auth/me')).body as { id: string };

    const all = await platform.get('audit?pageSize=200');
    expect(all.status).toBe(200);
    expect(all.body.page).toBe(1);
    expect(all.body.total).toBeGreaterThanOrEqual(3);

    const forA = await platform.get(`audit?tenantId=${a.tenantId}`);
    expect(forA.status).toBe(200);
    const rowsA = forA.body.rows as AuditView[];
    // Newest first: the suspend came after the create.
    expect(rowsA.map((r) => r.action)).toEqual([
      'platform.tenant.suspend',
      'platform.tenant.create',
    ]);
    expect(rowsA[0]!.tenant).toEqual({
      id: a.tenantId,
      name: 'Tenant aud1',
      firmCode: a.firmCode,
    });
    expect(rowsA.every((r) => r.actor?.id === me.id)).toBe(true);
    expect(forA.body.total).toBe(2);

    const creates = await platform.get(
      `audit?action=platform.tenant.create&actorId=${me.id}&pageSize=200`,
    );
    const createRows = creates.body.rows as AuditView[];
    expect(createRows.every((r) => r.action === 'platform.tenant.create')).toBe(true);
    expect(createRows.map((r) => r.tenant?.id)).toEqual(
      expect.arrayContaining([a.tenantId, b.tenantId]),
    );

    // Paging: one row per page, the second page holds the older row.
    const page2 = await platform.get(`audit?tenantId=${a.tenantId}&page=2&pageSize=1`);
    expect((page2.body.rows as AuditView[]).map((r) => r.action)).toEqual([
      'platform.tenant.create',
    ]);
    expect(page2.body.total).toBe(2);

    // An admin with no actions matches nothing.
    const nobody = await platform.get(`audit?actorId=${randomUUID()}`);
    expect(nobody.body).toMatchObject({ rows: [], total: 0 });

    const filters = await platform.get('audit/filters');
    expect(filters.status).toBe(200);
    expect(filters.body.actions).toEqual(
      expect.arrayContaining(['platform.tenant.create', 'platform.tenant.suspend']),
    );
    expect((filters.body.admins as { id: string }[]).map((u) => u.id)).toContain(me.id);
  });

  it('validates the query strictly and needs a platform token', async () => {
    expect((await platform.get('audit?tenantId=not-a-uuid')).status).toBe(400);
    expect((await platform.get('audit?pageSize=500')).status).toBe(400);
    expect((await platform.get('audit?tenantID=x')).status).toBe(400);
    expect((await platform.get('audit', 'not-a-token')).status).toBe(401);
  });
});
