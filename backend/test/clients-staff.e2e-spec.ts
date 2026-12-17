import 'reflect-metadata';
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { AppConfig } from '../src/core/config/app-config.js';
import { LOG_STREAM } from '../src/core/logging/logging.module.js';
import { CSRF_HEADER_VALUE } from '../src/modules/auth/presentation/auth-http.js';
import {
  TEST_PASSWORD,
  createClientLookups,
  createFixture,
  createFixtureUser,
  deleteFixtures,
  type Fixture,
  type FixtureUser,
} from './support/fixtures.js';

/**
 * End-to-end tests of the client master, staff, organization and credentials against the real
 * database and HTTP stack: permissions, hierarchy visibility, atomic codes, audit rows, the
 * encrypted credentials and the temporary-password flow.
 */

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be set for the integration tests`);
  return value;
}

const COOKIE = process.env.REFRESH_COOKIE_NAME ?? 'acrms_rt';
const owner = new pg.Pool({ connectionString: env('MIGRATION_DATABASE_URL') });
const SECRET = 'Plant-Secret-7c1e-QZ';

let app: INestApplication;
let A: Fixture;
let B: Fixture;
let board: FixtureUser;
let manager: FixtureUser;
let lead: FixtureUser;
let lead2: FixtureUser;
let member: FixtureUser;
let member2: FixtureUser;
let plain: FixtureUser;
const tokens = new Map<string, string>();

/** Everything the app under test writes to its request log. */
const logs: string[] = [];

async function createApp(): Promise<INestApplication> {
  const logStream = new Writable({
    write(chunk: Buffer | string, _encoding, callback) {
      logs.push(chunk.toString());
      callback();
    },
  });
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(LOG_STREAM)
    .useValue(logStream)
    .compile();
  const created = moduleRef.createNestApplication();
  configureApp(created, created.get(AppConfig));
  await created.init();
  return created;
}

async function login(f: Fixture, username: string, password = TEST_PASSWORD) {
  const res = await request(app.getHttpServer())
    .post('/api/v1/auth/login')
    .send({ firmCode: f.firmCode, username, password });
  const setCookie = (res.headers['set-cookie'] as unknown as string[] | undefined) ?? [];
  const cookie = setCookie.find((c) => c.startsWith(`${COOKIE}=`))?.split(';')[0] ?? '';
  return { status: res.status, body: res.body as Record<string, unknown>, cookie };
}

async function tokenFor(f: Fixture, user: FixtureUser): Promise<string> {
  const cached = tokens.get(user.id);
  if (cached) return cached;
  const res = await login(f, user.username);
  expect(res.status).toBe(200);
  const token = res.body.accessToken as string;
  tokens.set(user.id, token);
  return token;
}

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
async function api(
  method: Method,
  path: string,
  user: FixtureUser,
  body?: unknown,
  f: Fixture = A,
): Promise<request.Response> {
  const req = request(app.getHttpServer())
    [method](`/api/v1${path}`)
    .set('Authorization', `Bearer ${await tokenFor(f, user)}`);
  return body === undefined ? req : req.send(body as object);
}

const q = async <T extends pg.QueryResultRow>(sql: string, params: unknown[] = []): Promise<T[]> =>
  (await owner.query<T>(sql, params)).rows;

let panCounter = 0;
function uniquePan(): string {
  const n = ++panCounter;
  const letters = (i: number) =>
    String.fromCharCode(65 + ((i * 7 + n) % 26)) + String.fromCharCode(65 + ((i * 3 + n * 5) % 26));
  return `${letters(1)}${letters(2)}C${String(1000 + n).padStart(4, '0')}${String.fromCharCode(65 + (n % 26))}`;
}
/** A well-formed GSTIN for `pan`; the format only (the API does not verify the checksum). */
const gstinFor = (pan: string): string => `32${pan}1Z5`;

function clientBody(overrides: Record<string, unknown> = {}) {
  const pan = uniquePan();
  return {
    name: `Client ${pan}`,
    city: 'Kochi',
    district: 'Ernakulam',
    pinCode: 682001,
    state: 'Kerala',
    country: 'India',
    email: 'accounts@client.test',
    phone: '9847012345',
    organisationType: 'pvt-co',
    cinFrn: 'U12345KL2020PTC123456',
    incorporationDate: '2020-03-05',
    pan,
    gstin: gstinFor(pan),
    directors: [
      {
        name: 'Asha Verma',
        designation: 'Managing Director',
        mobile: '9847000222',
        email: 'asha@client.test',
      },
      { name: 'Ravi Verma', designation: '', mobile: '', email: '' },
    ],
    lawKeys: ['MCA', 'GST'],
    clientType: 'corporate',
    ...overrides,
  };
}

beforeAll(async () => {
  process.env.THROTTLE_LOGIN_LIMIT = '10000';
  process.env.THROTTLE_REFRESH_LIMIT = '10000';
  process.env.THROTTLE_DEFAULT_LIMIT = '10000';
  A = await createFixture(owner, 'cs-a');
  B = await createFixture(owner, 'cs-b');
  for (const f of [A, B]) await createClientLookups(owner, f.tenantId);
  board = await createFixtureUser(owner, A, 'board');
  manager = await createFixtureUser(owner, A, 'manager', { managerId: board.id });
  lead = await createFixtureUser(owner, A, 'lead', { managerId: manager.id });
  lead2 = await createFixtureUser(owner, A, 'lead', { managerId: manager.id });
  member = await createFixtureUser(owner, A, 'member', { managerId: lead.id });
  member2 = await createFixtureUser(owner, A, 'member', { managerId: lead2.id });
  plain = await createFixtureUser(owner, A, 'plain', { managerId: manager.id });
  app = await createApp();
});

afterAll(async () => {
  await app.close();
  await deleteFixtures(owner, [A.tenantId, B.tenantId]);
  await owner.end();
});

describe('clients', () => {
  it('creates a client with directors, laws and a permanent code, and never returns credentials', async () => {
    const res = await api('post', '/clients', manager, clientBody());
    expect(res.status).toBe(201);
    const body = res.body as Record<string, any>;
    expect(body.clientCode).toMatch(/^CLI-\d{4}$/);
    expect(body.organisationTypeLabel).toBe('Pvt Co');
    expect(body.directors).toHaveLength(2);
    expect(body.directors[0].designation).toBe('Managing Director');
    expect(body.directors[1].designation).toBeNull();
    expect(body.lawKeys).toEqual(['GST', 'MCA']);
    expect(body.active).toBe(true);
    expect(JSON.stringify(body)).not.toMatch(/credential|password|ciphertext/i);
    const audit = await q(
      `SELECT changes FROM audit_logs WHERE "entityId" = $1 AND action = 'client.create'`,
      [body.id],
    );
    expect(audit).toHaveLength(1);
  });

  it('validates PAN, GSTIN, CIN/FRN, dates and email on the server', async () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ pan: 'BAD' }, 'pan'],
      [{ gstin: '32ABCDE1234F1Z5' }, 'gstin'], // does not contain the PAN
      [{ cinFrn: 'NOT-A-CIN' }, 'cinFrn'],
      [{ incorporationDate: '2999-01-01' }, 'incorporationDate'],
      [{ incorporationDate: '31/02/2020' }, 'incorporationDate'],
      [{ email: 'nope' }, 'email'],
      [{ directors: [{ name: 'X', designation: 'x'.repeat(101) }] }, 'directors.0.designation'],
      [{ name: '   ' }, 'name'],
    ];
    for (const [override, path] of cases) {
      const res = await api('post', '/clients', manager, clientBody(override));
      expect(res.status, JSON.stringify(override)).toBe(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
      expect(JSON.stringify(res.body.details)).toContain(path);
    }
  });

  it('rejects unknown fields such as clientCode, id and tenantId', async () => {
    for (const extra of [
      { clientCode: 'CLI-9999' },
      { id: randomUUID() },
      { tenantId: B.tenantId },
    ]) {
      const res = await api('post', '/clients', manager, clientBody(extra));
      expect(res.status).toBe(400);
    }
  });

  it('searches by name, code, PAN and GSTIN, filters by status and paginates', async () => {
    const body = clientBody({ name: 'Zebra Searchable Traders' });
    const created = (await api('post', '/clients', manager, body)).body;
    for (const term of [
      'zebra searchable',
      created.clientCode.toLowerCase(),
      body.pan.toLowerCase(),
      body.gstin,
    ]) {
      const res = await api('get', `/clients?q=${encodeURIComponent(term)}`, member);
      expect(res.status).toBe(200);
      expect(res.body.items.map((c: { id: string }) => c.id)).toContain(created.id);
      expect(res.body.total).toBeGreaterThanOrEqual(1);
    }
    expect((await api('get', '/clients?active=false', member)).body.items).toEqual([]);
    const page = await api('get', '/clients?page=1&pageSize=2', member);
    expect(page.body.items.length).toBeLessThanOrEqual(2);
    expect(page.body.pageSize).toBe(2);
    expect((await api('get', '/clients?pageSize=1000', member)).status).toBe(400);
  });

  it('keeps the client code on update and writes a before/after audit row', async () => {
    const created = (await api('post', '/clients', manager, clientBody())).body;
    const update = clientBody({ name: 'Renamed Client', pan: created.pan, gstin: created.gstin });
    const res = await api('put', `/clients/${created.id}`, manager, update);
    expect(res.status).toBe(200);
    expect(res.body.clientCode).toBe(created.clientCode);
    expect(res.body.name).toBe('Renamed Client');
    const rows = await q<{ changes: { fields: string[] } }>(
      `SELECT changes FROM audit_logs WHERE "entityId" = $1 AND action = 'client.update'`,
      [created.id],
    );
    expect(rows[0]!.changes.fields).toContain('name');
    // The code is also protected by a database trigger.
    await expect(
      owner.query(`UPDATE clients SET "clientCode" = 'CLI-9999' WHERE id = $1`, [created.id]),
    ).rejects.toThrow(/permanent/);
  });

  it('deactivates and reactivates (audited) and has no delete', async () => {
    const created = (await api('post', '/clients', manager, clientBody())).body;
    expect(
      (await api('patch', `/clients/${created.id}/active`, manager, { active: false })).status,
    ).toBe(204);
    expect((await api('get', `/clients/${created.id}`, manager)).body.active).toBe(false);
    expect(
      (await api('patch', `/clients/${created.id}/active`, manager, { active: true })).status,
    ).toBe(204);
    const actions = (
      await q<{ action: string }>(
        `SELECT action FROM audit_logs WHERE "entityId" = $1 ORDER BY "createdAt"`,
        [created.id],
      )
    ).map((r) => r.action);
    expect(actions).toEqual(
      expect.arrayContaining(['client.create', 'client.deactivate', 'client.reactivate']),
    );
    expect((await api('delete', `/clients/${created.id}`, manager)).status).toBe(404);
  });

  it('answers 409 for a duplicate PAN and 404 for another tenant, and enforces permissions', async () => {
    const body = clientBody();
    expect((await api('post', '/clients', manager, body)).status).toBe(201);
    const dup = await api('post', '/clients', manager, clientBody({ pan: body.pan, gstin: null }));
    expect(dup.status).toBe(409);

    // plain user has no clients.view; member has view only.
    expect((await api('get', '/clients', plain)).status).toBe(403);
    expect((await api('post', '/clients', member, clientBody())).status).toBe(403);
    const created = (await api('post', '/clients', manager, clientBody())).body;
    expect((await api('put', `/clients/${created.id}`, member, clientBody())).status).toBe(403);
    expect(
      (await api('patch', `/clients/${created.id}/active`, lead, { active: false })).status,
    ).toBe(403);

    // Tenant B cannot see tenant A's client.
    const bUser = await createFixtureUser(owner, B, 'manager');
    expect((await api('get', `/clients/${created.id}`, bUser, undefined, B)).status).toBe(404);
  });

  it('limits clients to the actor’s branches', async () => {
    const other = (await api('post', '/clients', board, clientBody({ branchId: A.otherBranchId })))
      .body;
    expect(other.branchId).toBe(A.otherBranchId);
    // member only has access to the main branch: not listed, not readable.
    const list = await api('get', `/clients?q=${other.clientCode}`, member);
    expect(list.body.items).toEqual([]);
    expect((await api('get', `/clients/${other.id}`, member)).status).toBe(404);
    // manager cannot create in a branch they cannot use.
    const denied = await api(
      'post',
      '/clients',
      manager,
      clientBody({ branchId: A.otherBranchId }),
    );
    expect(denied.status).toBe(403);
    // Board (all branches) can.
    expect((await api('get', `/clients/${other.id}`, board)).status).toBe(200);
  });

  it('serves reference data', async () => {
    const ref = await api('get', '/clients/reference-data', member);
    expect(ref.body.organisationTypes.map((t: { key: string }) => t.key)).toEqual(
      expect.arrayContaining(['pvt-co', 'individual']),
    );
    expect(ref.body.laws.length).toBe(3);
  });

  it('creates an individual client without any corporate field, in its own table', async () => {
    const pan = uniquePan();
    const individual = {
      clientType: 'individual',
      name: `Person ${pan}`,
      phone: '9847000444',
      city: 'Kochi',
      district: 'Ernakulam',
      pinCode: 682001,
      state: 'Kerala',
      country: 'India',
      landmark: 'Near the park',
      pan,
      dateOfBirth: '1990-04-12',
      lawKeys: ['GST'],
    };
    const res = await api('post', '/clients', manager, individual);
    expect(res.status).toBe(201);
    expect(res.body.clientType).toBe('individual');
    expect(res.body).toMatchObject({
      district: 'Ernakulam',
      pinCode: 682001,
      state: 'Kerala',
      country: 'India',
      landmark: 'Near the park',
    });
    expect(res.body.dateOfBirth).toBe('1990-04-12');
    expect(res.body.organisationType).toBeNull();
    expect(res.body.gstin).toBeNull();
    expect(res.body.directors).toEqual([]);
    expect(res.body.clientCode).toMatch(/^CLI-\d{4,}$/);
    const rows = await q<{ n: string }>(
      `SELECT (SELECT count(*) FROM individual_clients WHERE "clientId" = $1)::text AS n`,
      [res.body.id],
    );
    expect(rows[0].n).toBe('1');
    const corp = await q<{ n: string }>(
      `SELECT count(*)::text AS n FROM corporate_clients WHERE "clientId" = $1`,
      [res.body.id],
    );
    expect(corp[0].n).toBe('0');

    // Corporate-only fields are rejected for an individual, and the type cannot change.
    for (const extra of [
      { gstin: gstinFor(pan) },
      { organisationType: 'pvt-co' },
      { directors: [] },
    ]) {
      expect(
        (await api('post', '/clients', manager, { ...individual, pan: uniquePan(), ...extra }))
          .status,
      ).toBe(400);
    }
    const { clientType: _t, ...rest } = clientBody();
    expect(
      (await api('put', `/clients/${res.body.id}`, manager, { ...rest, clientType: 'corporate' }))
        .status,
    ).toBe(400);
    expect(
      (await api('get', '/clients?clientType=individual&pageSize=100', manager)).body.items.every(
        (c: { clientType: string }) => c.clientType === 'individual',
      ),
    ).toBe(true);
  });

  it('rejects the removed previousAuditor and teamIds fields', async () => {
    for (const extra of [{ previousAuditor: 'X' }, { teamIds: [] }]) {
      expect((await api('post', '/clients', manager, clientBody(extra))).status).toBe(400);
    }
  });
});

describe('permanent codes', () => {
  it('issues unique, gap-free client codes under parallel creates', async () => {
    const before = (
      await q<{ lastValue: number }>(
        `SELECT "lastValue" FROM code_sequences WHERE "tenantId" = $1 AND kind = 'client'`,
        [A.tenantId],
      )
    )[0]!.lastValue;
    const results = await Promise.all(
      Array.from({ length: 12 }, () => api('post', '/clients', manager, clientBody())),
    );
    expect(results.every((r) => r.status === 201)).toBe(true);
    const codes = results.map((r) => r.body.clientCode as string);
    expect(new Set(codes).size).toBe(12);
    const numbers = codes.map((c) => Number(c.slice(4))).sort((a, b) => a - b);
    expect(numbers).toEqual(Array.from({ length: 12 }, (_, i) => before + 1 + i));
  });

  it('a login has no code of its own: the default username is the linked employee code', async () => {
    const employee = await api('post', '/hr/employees', board, {
      firstName: 'Linked',
      lastName: 'Person',
      joinDate: '2026-04-01',
    });
    expect(employee.status).toBe(201);
    const code: string = employee.body.code;
    expect(code).toMatch(/^ACR-\d{4}$/); // the tenant's employeeCodePrefix (default ACR)

    const linked = await api('post', '/users', manager, {
      name: 'Linked Person',
      employeeId: employee.body.id,
      positionId: A.positions.lead,
      generateTemporaryPassword: true,
    });
    expect(linked.status).toBe(201);
    expect(linked.body.user.username).toBe(code.toLowerCase());
    expect(linked.body.user.employeeCode).toBe(code);
    expect(linked.body.user.email).toBeNull();
    // Signs in with the code in any case.
    expect(
      (await login(A, code.toUpperCase(), linked.body.temporaryPassword as string)).status,
    ).toBe(200);

    // One login per employee.
    const second = await api('post', '/users', manager, {
      name: 'Second Login',
      username: `second.${randomUUID().slice(0, 6)}`,
      employeeId: employee.body.id,
      positionId: A.positions.lead,
      generateTemporaryPassword: true,
    });
    expect(second.status).toBe(409);
    // An employee with a login cannot be hard-deleted.
    const removed = await api('delete', `/hr/employees/${employee.body.id}`, board);
    expect(removed.status).toBe(409);
    expect(removed.body.code).toBe('HAS_LOGIN');
  });

  it('links a login to a CA or CMA article (one login per article, never employee AND article)', async () => {
    const cma = await api('post', '/hr/cma', board, {
      firstName: 'Cma',
      lastName: 'Article',
      joinDate: '2026-04-01',
    });
    expect(cma.status).toBe(201);
    const options = await api('get', '/hr/cma/options', board);
    expect(options.status).toBe(200);
    expect(options.body.some((o: { id: string }) => o.id === cma.body.id)).toBe(true);

    const username = `cma.${randomUUID().slice(0, 6)}`;
    const linked = await api('post', '/users', manager, {
      name: 'Cma Article',
      username,
      articleId: cma.body.id,
      positionId: A.positions.lead,
      generateTemporaryPassword: true,
    });
    expect(linked.status).toBe(201);
    expect(linked.body.user.articleId).toBe(cma.body.id);
    expect(linked.body.user.employeeId).toBeNull();
    expect(linked.body.user.employeeCode).toBe(cma.body.code);

    // One login per article.
    const second = await api('post', '/users', manager, {
      name: 'Second Login',
      username: `second.${randomUUID().slice(0, 6)}`,
      articleId: cma.body.id,
      positionId: A.positions.lead,
      generateTemporaryPassword: true,
    });
    expect(second.status).toBe(409);
    // Both links at once is a 400.
    const employee = await api('post', '/hr/employees', board, {
      firstName: 'Both',
      lastName: 'Links',
      joinDate: '2026-04-01',
    });
    const both = await api('post', '/users', manager, {
      name: 'Both Links',
      username: `both.${randomUUID().slice(0, 6)}`,
      employeeId: employee.body.id,
      articleId: cma.body.id,
      positionId: A.positions.lead,
      generateTemporaryPassword: true,
    });
    expect(both.status).toBe(400);
    // An article with a login cannot be hard-deleted.
    const removed = await api('delete', `/hr/cma/${cma.body.id}`, board);
    expect(removed.status).toBe(409);
    expect(removed.body.code).toBe('HAS_LOGIN');
  });

  it('a Board login for a linked person takes dates, address and manager from People', async () => {
    // The People manager, with a login of its own.
    const boss = await api('post', '/hr/employees', board, {
      firstName: 'People',
      lastName: 'Boss',
      joinDate: '2025-01-01',
    });
    expect(boss.status).toBe(201);
    const bossLogin = await api('post', '/users', board, {
      name: 'People Boss',
      username: `boss.${randomUUID().slice(0, 6)}`,
      employeeId: boss.body.id,
      positionId: A.positions.lead,
      managerId: null,
      generateTemporaryPassword: true,
    });
    expect(bossLogin.status).toBe(201);

    const ca = await api('post', '/hr/articles', board, {
      firstName: 'Ca',
      lastName: 'Article',
      joinDate: '2026-04-01',
      dateOfBirth: '2000-05-06',
      reportingManagerId: boss.body.id,
      address: { houseName: 'Rose Villa', postOffice: 'Kaloor', district: 'Ernakulam', pinCode: 682017, state: 'Kerala' },
    });
    expect(ca.status).toBe(201);
    const linked = await api('post', '/users', board, {
      name: 'Ca Article',
      username: `ca.${randomUUID().slice(0, 6)}`,
      articleId: ca.body.id,
      positionId: A.positions.lead,
      generateTemporaryPassword: true,
    });
    expect(linked.status).toBe(201);
    expect(linked.body.user.managerId).toBe(bossLogin.body.user.id);
    expect(linked.body.user.dateOfBirth).toBe('2000-05-06');
    expect(linked.body.user.dateOfJoining).toBe('2026-04-01');
    expect(linked.body.user.address).toBe('Rose Villa, Kaloor, Ernakulam, Kerala, 682017');
  });

  it('requires a username when no employee is linked and refuses code-like names', async () => {
    const base = { name: 'No Name', positionId: A.positions.lead, generateTemporaryPassword: true };
    const missing = await api('post', '/users', manager, base);
    expect(missing.status).toBe(400);
    expect(missing.body.code).toBe('USERNAME_REQUIRED');
    for (const username of ['acr-0999', 'x', 'has space', 'émile']) {
      const res = await api('post', '/users', manager, { ...base, username });
      expect(res.status, username).toBe(400);
    }
    // Trimmed and stored in lower case.
    const ok = await api('post', '/users', manager, {
      ...base,
      username: `  Mixed.Case.${randomUUID().slice(0, 6)} `,
    });
    expect(ok.status).toBe(201);
    expect(ok.body.user.username).toMatch(/^mixed\.case\.[0-9a-f]{6}$/);
  });

  it('lets an admin change a username, audited; never their own; unique; hierarchy enforced', async () => {
    const created = await api('post', '/users', manager, {
      name: 'Rename Me',
      username: `rename.${randomUUID().slice(0, 6)}`,
      positionId: A.positions.lead,
      password: 'Quiet-River-Phrase-6!',
    });
    const id: string = created.body.user.id;
    const before: string = created.body.user.username;
    const after = `renamed.${randomUUID().slice(0, 6)}`;

    const changed = await api('patch', `/users/${id}/username`, manager, {
      username: after.toUpperCase(),
    });
    expect(changed.status).toBe(200);
    expect(changed.body.username).toBe(after);
    const [row] = await q<{ changes: { before: string; after: string } }>(
      `SELECT changes FROM audit_logs WHERE "entityId" = $1 AND action = 'user.username.change'`,
      [id],
    );
    expect(row!.changes).toEqual({ before, after });
    await owner.query(`UPDATE users SET "mustChangePassword" = false WHERE id = $1`, [id]);
    expect((await login(A, before, 'Quiet-River-Phrase-6!')).status).toBe(401);
    expect((await login(A, after, 'Quiet-River-Phrase-6!')).status).toBe(200);

    // Taken by someone else: 409. Code-like: 400. Yourself: 403. Above you: hidden (404).
    expect(
      (await api('patch', `/users/${id}/username`, manager, { username: member.username })).status,
    ).toBe(409);
    expect(
      (await api('patch', `/users/${id}/username`, manager, { username: 'acr-0001' })).status,
    ).toBe(400);
    expect(
      (await api('patch', `/users/${manager.id}/username`, manager, { username: 'me.again' }))
        .status,
    ).toBe(403);
    expect([403, 404]).toContain(
      (await api('patch', `/users/${manager.id}/username`, lead, { username: 'not.mine' })).status,
    );
    // The general edit endpoint does not take a username or an employee code.
    expect((await api('patch', `/users/${id}`, manager, { username: 'other.way' })).status).toBe(
      400,
    );
    expect((await api('patch', `/users/${id}`, board, { employeeCode: 'EMP-9999' })).status).toBe(
      400,
    );
  });

  it('keeps the username when the position changes, and the role follows the position', async () => {
    const created = await api('post', '/users', board, {
      name: 'Promotable Person',
      username: `promo.${randomUUID().slice(0, 6)}`,
      positionId: A.positions.member,
      managerId: lead.id,
      generateTemporaryPassword: true,
    });
    const { id, username } = created.body.user;
    const moved = await api('patch', `/users/${id}`, board, {
      positionId: A.positions.lead,
      managerId: manager.id,
    });
    expect(moved.status).toBe(200);
    expect(moved.body.username).toBe(username);
    expect(moved.body.positionId).toBe(A.positions.lead);
    const roles = await q<{ roleId: string }>(
      `SELECT "roleId" FROM user_roles WHERE "userId" = $1`,
      [id],
    );
    expect(roles.map((r) => r.roleId)).toEqual([A.roles.lead]);
  });
});

describe('password reset (no email: temporary password)', () => {
  // "plain" plays HR: a sibling of the leads under the manager, with users.reset_password.
  beforeAll(async () => {
    await owner.query(
      `INSERT INTO role_permissions ("tenantId", "roleId", "permissionId")
       SELECT $1, $2, id FROM permissions WHERE key = ANY($3)
       ON CONFLICT DO NOTHING`,
      [A.tenantId, A.roles.plain, ['users.view', 'users.reset_password']],
    );
  });
  // Later tests expect "plain" without these permissions.
  afterAll(async () => {
    await owner.query(
      `DELETE FROM role_permissions WHERE "tenantId" = $1 AND "roleId" = $2
       AND "permissionId" IN (SELECT id FROM permissions WHERE key = ANY($3))`,
      [A.tenantId, A.roles.plain, ['users.view', 'users.reset_password']],
    );
  });

  const reset = (actor: FixtureUser, id: string, currentPassword = TEST_PASSWORD) =>
    api('post', `/users/${id}/reset-password`, actor, { currentPassword });

  it('lets a holder reset anyone except themselves and the people above them', async () => {
    const listed = await api('get', '/users/resettable?pageSize=100', plain);
    expect(listed.status).toBe(200);
    const ids = listed.body.items.map((u: { id: string }) => u.id);
    expect(ids).toEqual(expect.arrayContaining([lead.id, lead2.id, member.id, member2.id]));
    for (const above of [plain.id, manager.id, board.id]) expect(ids).not.toContain(above);

    expect((await reset(plain, plain.id)).status).toBe(403);
    expect((await reset(plain, manager.id)).status).toBe(403);
    expect((await reset(plain, board.id)).status).toBe(403);
    // Without the permission: 403.
    expect((await reset(member, member2.id)).status).toBe(403);
  });

  it('rolls the whole reset back when the session revoke fails: old password and sessions intact', async () => {
    const target = await createFixtureUser(owner, A, 'member', { managerId: lead2.id });
    const session = await login(A, target.username);
    expect(session.status).toBe(200);
    const [before] = await q<{ passwordHash: string; mustChangePassword: boolean }>(
      `SELECT "passwordHash", "mustChangePassword" FROM users WHERE id = $1`,
      [target.id],
    );
    // Test-only trigger: the revoke step (and only it, only for this user) fails.
    await owner.query(`
      CREATE OR REPLACE FUNCTION test_fail_reset_revoke() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW."userId" = '${target.id}' AND NEW."revokedReason" = 'password_reset' THEN
          RAISE EXCEPTION 'forced revoke failure';
        END IF;
        RETURN NEW;
      END $$`);
    await owner.query(`CREATE TRIGGER test_fail_reset_revoke BEFORE UPDATE ON sessions
      FOR EACH ROW EXECUTE FUNCTION test_fail_reset_revoke()`);
    try {
      expect((await reset(plain, target.id)).status).toBe(500);
    } finally {
      await owner.query(`DROP TRIGGER IF EXISTS test_fail_reset_revoke ON sessions`);
      await owner.query(`DROP FUNCTION IF EXISTS test_fail_reset_revoke()`);
    }

    const [after] = await q<{ passwordHash: string; mustChangePassword: boolean }>(
      `SELECT "passwordHash", "mustChangePassword" FROM users WHERE id = $1`,
      [target.id],
    );
    expect(after).toEqual(before);
    const live = await q(`SELECT 1 FROM sessions WHERE "userId" = $1 AND "revokedAt" IS NULL`, [
      target.id,
    ]);
    expect(live).toHaveLength(1);
    const audited = await q(
      `SELECT 1 FROM audit_logs WHERE "entityId" = $1 AND action = 'user.password.reset'`,
      [target.id],
    );
    expect(audited).toHaveLength(0);
    // The old password still works and the existing session is still usable.
    expect((await login(A, target.username)).status).toBe(200);
    const me = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${session.body.accessToken as string}`);
    expect(me.status).toBe(200);
  });

  it('revokes every session, forces a password change and audits; the old password stops working', async () => {
    const target = await createFixtureUser(owner, A, 'member', { managerId: lead2.id });
    const session = await login(A, target.username);
    expect(session.status).toBe(200);

    const wrong = await reset(plain, target.id, 'Not-My-Password-1!');
    expect(wrong.status).toBe(403);
    expect(wrong.body.code).toBe('INVALID_PASSWORD');

    const res = await reset(plain, target.id);
    expect(res.status).toBe(200);
    const temporary = res.body.temporaryPassword as string;
    expect(typeof temporary).toBe('string');

    const live = await q(`SELECT 1 FROM sessions WHERE "userId" = $1 AND "revokedAt" IS NULL`, [
      target.id,
    ]);
    expect(live).toHaveLength(0);
    const [row] = await q<{ mustChangePassword: boolean }>(
      `SELECT "mustChangePassword" FROM users WHERE id = $1`,
      [target.id],
    );
    expect(row!.mustChangePassword).toBe(true);
    expect((await login(A, target.username)).status).toBe(401);
    const fresh = await login(A, target.username, temporary);
    expect(fresh.status).toBe(200);
    expect((fresh.body.user as { mustChangePassword: boolean }).mustChangePassword).toBe(true);

    const actions = (
      await q<{ action: string; changes: unknown }>(
        `SELECT action, changes FROM audit_logs WHERE "entityId" = $1`,
        [target.id],
      )
    ).map((r) => r.action);
    expect(actions).toEqual(
      expect.arrayContaining(['user.password.reset', 'user.password.reset.denied']),
    );
    const audit = await q(`SELECT changes FROM audit_logs WHERE "entityId" = $1`, [target.id]);
    expect(JSON.stringify(audit)).not.toContain(temporary);
  });
});

describe('credentials', () => {
  let clientId: string;

  beforeAll(async () => {
    clientId = (await api('post', '/clients', manager, clientBody())).body.id;
  });

  it('stores values encrypted and never returns them from any list or get endpoint', async () => {
    const set = await api('put', `/clients/${clientId}/credentials`, manager, {
      key: 'mca.password',
      value: SECRET,
    });
    expect(set.status).toBe(204);

    const row = (
      await q<Record<string, Buffer | string>>(
        `SELECT * FROM client_credentials WHERE "clientId" = $1`,
        [clientId],
      )
    )[0]!;
    expect(Buffer.from(row.ciphertext as Buffer).toString('utf8')).not.toContain(SECRET);
    expect((row.iv as Buffer).length).toBe(12);
    expect((row.authTag as Buffer).length).toBe(16);
    expect(row.keyId).toBe('v1');
    expect(JSON.stringify(row)).not.toContain(SECRET);

    const responses = [
      await api('get', `/clients/${clientId}`, manager),
      await api('get', '/clients?pageSize=100', manager),
      await api('get', `/clients/${clientId}/credentials/audit`, manager),
      await api('get', '/users?pageSize=100', manager),
      await api('get', '/users/assignable', manager),
      await api('get', '/departments', manager),
      await api('get', '/positions', manager),
      await api('get', '/roles', manager),
      await api('get', '/auth/me', manager),
    ];
    for (const res of responses) {
      expect(res.status).toBe(200);
      expect(JSON.stringify(res.body)).not.toContain(SECRET);
    }
    expect((await api('get', `/clients/${clientId}`, manager)).body.credentialsSet).toEqual([
      'mca.password',
    ]);

    // Audit rows describe WHAT changed, never the value.
    const audit = await q<{ changes: unknown }>(
      `SELECT changes FROM audit_logs WHERE "entityId" = $1`,
      [clientId],
    );
    expect(JSON.stringify(audit)).not.toContain(SECRET);
    // There is no endpoint that reads a value back except the reveal.
    for (const path of [
      `/clients/${clientId}/credentials`,
      `/clients/${clientId}/credentials/mca.password`,
    ]) {
      expect((await api('get', path, manager)).status).toBe(404);
    }
  });

  it('refuses unknown fields and over-long values', async () => {
    expect(
      (
        await api('put', `/clients/${clientId}/credentials`, manager, {
          key: 'nope.id',
          value: 'x',
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await api('put', `/clients/${clientId}/credentials`, manager, {
          key: 'mca.id',
          value: 'x'.repeat(500),
        })
      ).status,
    ).toBe(400);
    expect(
      (await api('put', `/clients/${clientId}/credentials`, member, { key: 'mca.id', value: 'x' }))
        .status,
    ).toBe(403);
  });

  it('reveals only with the permission AND the current password, and writes the audit row', async () => {
    // member has clients.view but not clients.reveal_credentials.
    const noPermission = await api('post', `/clients/${clientId}/credentials/reveal`, member, {
      key: 'mca.password',
      password: TEST_PASSWORD,
    });
    expect(noPermission.status).toBe(403);

    const noPassword = await api('post', `/clients/${clientId}/credentials/reveal`, manager, {
      key: 'mca.password',
    });
    expect(noPassword.status).toBe(400);

    const wrong = await api('post', `/clients/${clientId}/credentials/reveal`, manager, {
      key: 'mca.password',
      password: 'Wrong-Password-1!',
    });
    expect(wrong.status).toBe(403);
    expect(wrong.body.code).toBe('INVALID_PASSWORD');
    expect(JSON.stringify(wrong.body)).not.toContain(SECRET);

    const ok = await api('post', `/clients/${clientId}/credentials/reveal`, manager, {
      key: 'mca.password',
      password: TEST_PASSWORD,
      worksheetId: 'ws-1',
    });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ value: SECRET });
    expect(ok.headers['cache-control']).toContain('no-store');

    const missing = await api('post', `/clients/${clientId}/credentials/reveal`, manager, {
      key: 'gst.password',
      password: TEST_PASSWORD,
    });
    expect(missing.status).toBe(404);

    const rows = await q<{ action: string; userId: string; changes: { field: string } }>(
      `SELECT action, "userId", changes FROM audit_logs WHERE "entityId" = $1 AND action LIKE 'client.credential.%' ORDER BY "createdAt"`,
      [clientId],
    );
    expect(rows.map((r) => r.action)).toEqual(
      expect.arrayContaining([
        'client.credential.update',
        'client.credential.reveal.denied',
        'client.credential.reveal',
      ]),
    );
    const reveal = rows.find((r) => r.action === 'client.credential.reveal')!;
    expect(reveal.userId).toBe(manager.id);
    expect(reveal.changes.field).toBe('mca.password');
    expect(JSON.stringify(rows)).not.toContain(SECRET);

    // The access log endpoint shows who did what, without values.
    const log = await api('get', `/clients/${clientId}/credentials/audit`, manager);
    expect(log.body.items.map((i: { action: string }) => i.action)).toEqual(
      expect.arrayContaining(['revealed', 'updated', 'denied']),
    );
    expect(JSON.stringify(log.body)).not.toContain(SECRET);
  });

  it('rate limits reveals to 5 per minute per user', async () => {
    const user = await createFixtureUser(owner, A, 'lead', { managerId: manager.id });
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await api('post', `/clients/${clientId}/credentials/reveal`, user, {
        key: 'mca.password',
        password: TEST_PASSWORD,
      });
      statuses.push(res.status);
    }
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
  });

  it('blocks reveal after 5 wrong passwords within 15 minutes, without locking the account', async () => {
    const user = await createFixtureUser(owner, A, 'lead', { managerId: manager.id });
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) {
      statuses.push(
        (
          await api('post', `/clients/${clientId}/credentials/reveal`, user, {
            key: 'mca.password',
            password: `Wrong-Password-${i}!`,
          })
        ).status,
      );
    }
    expect(statuses).toEqual([403, 403, 403, 403, 403]);
    const blocked = await q(
      `SELECT 1 FROM audit_logs WHERE "userId" = $1 AND action = 'client.credential.reveal.blocked'`,
      [user.id],
    );
    expect(blocked).toHaveLength(1);
    // Even the CORRECT password is refused while blocked ...
    const refused = await api('post', `/clients/${clientId}/credentials/reveal`, user, {
      key: 'mca.password',
      password: TEST_PASSWORD,
    });
    expect(refused.status).toBe(429);
    // ... but the account itself is not locked: login and other endpoints still work.
    expect((await login(A, user.username)).status).toBe(200);
    expect((await api('get', '/clients', user)).status).toBe(200);
  });

  it('lets a user reveal again once the 15-minute block has passed', async () => {
    const user = await createFixtureUser(owner, A, 'lead', { managerId: manager.id });
    // Backdated audit rows: 5 wrong passwords and a block that started 20 minutes ago.
    const client = await owner.connect();
    try {
      for (const [action, minutes] of [
        ['client.credential.reveal.denied', 25],
        ['client.credential.reveal.denied', 24],
        ['client.credential.reveal.denied', 23],
        ['client.credential.reveal.denied', 22],
        ['client.credential.reveal.denied', 21],
        ['client.credential.reveal.blocked', 20],
      ] as const) {
        await client.query(
          `INSERT INTO audit_logs ("tenantId", "userId", action, entity, "entityId", "createdAt")
           VALUES ($1, $2, $3, 'client', $4, now() - make_interval(mins => $5::int))`,
          [A.tenantId, user.id, action, clientId, minutes],
        );
      }
    } finally {
      client.release();
    }
    const ok = await api('post', `/clients/${clientId}/credentials/reveal`, user, {
      key: 'mca.password',
      password: TEST_PASSWORD,
    });
    expect(ok.status).toBe(200);
    // And a block that started 5 minutes ago still applies.
    const blockedUser = await createFixtureUser(owner, A, 'lead', { managerId: manager.id });
    await owner.query(
      `INSERT INTO audit_logs ("tenantId", "userId", action, entity, "entityId", "createdAt")
       VALUES ($1, $2, 'client.credential.reveal.blocked', 'client', $3, now() - interval '5 minutes')`,
      [A.tenantId, blockedUser.id, clientId],
    );
    const stillBlocked = await api('post', `/clients/${clientId}/credentials/reveal`, blockedUser, {
      key: 'mca.password',
      password: TEST_PASSWORD,
    });
    expect(stillBlocked.status).toBe(429);
    expect(stillBlocked.body.code).toBe('REVEAL_BLOCKED');
  });

  it('never writes secrets, passwords or temporary passwords to the logs', async () => {
    // The app under test logs into `logs`, so we can read exactly what a real deployment would log.
    const chunks = logs;
    const probeId = (await api('post', '/clients', manager, clientBody())).body.id as string;
    const probeSecret = 'Log-Probe-Secret-4d9b';
    const wrong = 'Wrong-Log-Probe-1!';
    let temporary = '';
    try {
      await api('put', `/clients/${probeId}/credentials`, manager, {
        key: 'gst.password',
        value: probeSecret,
      });
      await api('post', `/clients/${probeId}/credentials/reveal`, manager, {
        key: 'gst.password',
        password: wrong,
      });
      await api('post', `/clients/${probeId}/credentials/reveal`, manager, {
        key: 'gst.password',
        password: TEST_PASSWORD,
      });
      const created = await api('post', '/users', manager, {
        name: 'Log Probe',
        username: `probe.${randomUUID().slice(0, 6)}`,
        email: `probe-${randomUUID().slice(0, 6)}@staff.test`,
        positionId: A.positions.lead,
        generateTemporaryPassword: true,
      });
      temporary = created.body.temporaryPassword as string;
      await login(A, created.body.user.username, temporary);
      await login(A, manager.username, wrong);
      // Give the (asynchronous) log transport a moment to flush.
      await new Promise((resolve) => setTimeout(resolve, 500));
    } finally {
      // (nothing to restore: the stream stays attached to this app)
    }
    const output = chunks.join('');
    // Prove the capture works: request log lines are there ...
    expect(output).toContain('request completed');
    expect(output).toContain('/credentials/reveal');
    // ... and none of the sensitive values are.
    for (const value of [probeSecret, wrong, TEST_PASSWORD, temporary, SECRET]) {
      expect(value.length).toBeGreaterThan(8);
      expect(output, `log contains a sensitive value`).not.toContain(value);
    }
  });

  it('clears a value with an empty string and audits it', async () => {
    const id = (await api('post', '/clients', manager, clientBody())).body.id;
    await api('put', `/clients/${id}/credentials`, manager, { key: 'gst.id', value: 'TEMP-VALUE' });
    expect(
      (await api('put', `/clients/${id}/credentials`, manager, { key: 'gst.id', value: '' }))
        .status,
    ).toBe(204);
    expect((await api('get', `/clients/${id}`, manager)).body.credentialsSet).toEqual([]);
    const rows = await q(
      `SELECT 1 FROM audit_logs WHERE "entityId" = $1 AND action = 'client.credential.clear'`,
      [id],
    );
    expect(rows).toHaveLength(1);
  });
});

describe('staff visibility and rules', () => {
  it('shows Board everything and everyone else only themselves and their subtree', async () => {
    const all = await api('get', '/users?pageSize=100', board);
    expect(all.body.items.length).toBeGreaterThanOrEqual(7);

    const leadView = await api('get', '/users?pageSize=100', lead);
    const ids = leadView.body.items.map((u: { id: string }) => u.id);
    expect(ids).toEqual(expect.arrayContaining([lead.id, member.id]));
    expect(ids).not.toContain(member2.id);
    expect(ids).not.toContain(manager.id);
    expect(ids).not.toContain(board.id);
    const self = leadView.body.items.find((u: { id: string }) => u.id === lead.id);
    expect(self.canManage).toBe(false);
    expect(leadView.body.items.find((u: { id: string }) => u.id === member.id).canManage).toBe(
      true,
    );

    expect((await api('get', `/users/${member2.id}`, lead)).status).toBe(404);
    expect((await api('get', `/users/${member.id}`, lead)).status).toBe(200);
    expect((await api('get', '/users', plain)).status).toBe(403);
  });

  it('never returns password hashes', async () => {
    const res = await api('get', `/users/${member.id}`, board);
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|scrypt/i);
  });

  it('searches by name, username and email', async () => {
    for (const term of [member.username, member.email!.split('@')[0]!, 'Test member']) {
      const res = await api('get', `/users?q=${encodeURIComponent(term)}`, board);
      expect(res.body.items.map((u: { id: string }) => u.id)).toContain(member.id);
    }
  });

  it('lets a lead create people only in the position directly below theirs', async () => {
    const creatable = await api('get', '/users/creatable-positions', lead);
    expect(creatable.body.positionIds).toEqual([A.positions.member]);

    const ok = await api('post', '/users', lead, {
      name: 'Fresh Member',
      username: `fresh.${randomUUID().slice(0, 6)}`,
      email: `fresh-${randomUUID().slice(0, 6)}@staff.test`,
      phone: '9847000333',
      dateOfBirth: '1996-04-12',
      dateOfJoining: '2026-11-01',
      positionId: A.positions.member,
      managerId: manager.id, // ignored: new people report to the creator
      generateTemporaryPassword: true,
    });
    expect(ok.status).toBe(201);
    expect(ok.body.user.managerId).toBe(lead.id);
    expect(ok.body.user.username).toMatch(/^fresh\./);
    expect(ok.body.user.employeeCode).toBeNull();
    expect(ok.body.user.mustChangePassword).toBe(true);
    expect(typeof ok.body.temporaryPassword).toBe('string');
    expect(ok.headers['cache-control']).toContain('no-store');
    expect(JSON.stringify(ok.body)).not.toMatch(/passwordHash/);
    // The temporary password is shown once: neither the GET nor the audit row carries it.
    const again = await api('get', `/users/${ok.body.user.id}`, lead);
    expect(JSON.stringify(again.body)).not.toContain(ok.body.temporaryPassword);
    const audit = await q(`SELECT changes FROM audit_logs WHERE "entityId" = $1`, [
      ok.body.user.id,
    ]);
    expect(JSON.stringify(audit)).not.toContain(ok.body.temporaryPassword);

    const wrongLevel = await api('post', '/users', lead, {
      name: 'Too High',
      username: `high.${randomUUID().slice(0, 6)}`,
      email: `high-${randomUUID().slice(0, 6)}@staff.test`,
      positionId: A.positions.manager,
      generateTemporaryPassword: true,
    });
    expect(wrongLevel.status).toBe(403);
    const foreign = await api('post', '/users', manager, {
      name: 'Foreign',
      username: `foreign.${randomUUID().slice(0, 6)}`,
      email: `foreign-${randomUUID().slice(0, 6)}@staff.test`,
      positionId: B.positions.lead,
      generateTemporaryPassword: true,
    });
    expect(foreign.status).toBe(400);
  });

  it('accepts an admin-chosen password only if it passes the policy', async () => {
    const email = `chosen-${randomUUID().slice(0, 6)}@staff.test`;
    const username = `chosen.${randomUUID().slice(0, 6)}`;
    const base = { name: 'Chosen Person', username, email, positionId: A.positions.lead };
    expect((await api('post', '/users', manager, { ...base, password: 'short' })).status).toBe(400);
    expect(
      (await api('post', '/users', manager, { ...base, password: 'Password123!' })).body.code,
    ).toBe('WEAK_PASSWORD');
    expect((await api('post', '/users', manager, { ...base })).status).toBe(400); // neither password nor generate
    expect(
      (
        await api('post', '/users', manager, {
          ...base,
          password: 'Valid-Phrase-Number-7!',
          generateTemporaryPassword: true,
        })
      ).status,
    ).toBe(400);
    const ok = await api('post', '/users', manager, {
      ...base,
      password: 'Valid-Phrase-Number-7!',
    });
    expect(ok.status).toBe(201);
    expect(ok.body.temporaryPassword).toBeNull();
    expect(
      (await api('post', '/users', manager, { ...base, password: 'Another-Valid-Phrase-8!' }))
        .status,
    ).toBe(409); // username (and email) taken
  });

  it('enforces who may edit whom and who may move people', async () => {
    expect(
      (await api('patch', `/users/${member.id}`, lead, { name: 'Renamed Member' })).status,
    ).toBe(200);
    expect((await api('patch', `/users/${member2.id}`, lead, { name: 'Nope' })).status).toBe(404);
    expect((await api('patch', `/users/${lead.id}`, lead, { name: 'Self' })).status).toBe(403);
    // Only Board/GM with position.move may change position or manager.
    expect((await api('patch', `/users/${member.id}`, lead, { managerId: lead2.id })).status).toBe(
      403,
    );
    expect(
      (await api('patch', `/users/${member.id}`, manager, { positionId: A.positions.lead })).status,
    ).toBe(403);
    // No cycles: a person cannot report to one of their own reports.
    const cycle = await api('patch', `/users/${lead.id}`, board, { managerId: member.id });
    expect(cycle.status).toBe(400);
    expect(cycle.body.code).toBe('ORG_CYCLE');
    expect(
      (await api('patch', `/users/${lead.id}`, board, { dateOfBirth: '2999-01-01' })).status,
    ).toBe(400);
  });

  it('refuses to deactivate or delete yourself and checks permissions', async () => {
    expect((await api('post', `/users/${manager.id}/deactivate`, manager)).status).toBe(403);
    expect((await api('delete', `/users/${manager.id}`, manager)).status).toBe(403);
    expect((await api('post', `/users/${member.id}/deactivate`, member)).status).toBe(403);
  });

  it('deactivating a user ends their sessions at once, and reactivating restores access', async () => {
    const created = await api('post', '/users', manager, {
      name: 'Session Victim',
      username: `victim.${randomUUID().slice(0, 6)}`,
      email: `victim-${randomUUID().slice(0, 6)}@staff.test`,
      positionId: A.positions.lead,
      password: 'Blue-Harbor-Phrase-5!',
    });
    const victimId: string = created.body.user.id;
    // Clear the must-change flag so the user can work (the flow is tested separately).
    await owner.query(`UPDATE users SET "mustChangePassword" = false WHERE id = $1`, [victimId]);
    const first = await login(A, created.body.user.username, 'Blue-Harbor-Phrase-5!');
    const second = await login(A, created.body.user.username, 'Blue-Harbor-Phrase-5!');
    const token = first.body.accessToken as string;
    const asVictim = (path: string) =>
      request(app.getHttpServer()).get(`/api/v1${path}`).set('Authorization', `Bearer ${token}`);
    expect((await asVictim('/auth/me')).status).toBe(200);

    expect((await api('post', `/users/${victimId}/deactivate`, manager)).status).toBe(204);

    expect((await asVictim('/auth/me')).status).toBe(401);
    expect((await asVictim('/clients')).status).toBe(401);
    const refresh = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .set('Cookie', second.cookie);
    expect(refresh.status).toBe(401);
    expect((await login(A, created.body.user.username, 'Blue-Harbor-Phrase-5!')).status).toBe(401);
    const live = await q(`SELECT 1 FROM sessions WHERE "userId" = $1 AND "revokedAt" IS NULL`, [
      victimId,
    ]);
    expect(live).toHaveLength(0);

    // Deactivated staff are not assignable and show under the inactive filter.
    const assignable = await api('get', '/users/assignable', manager);
    expect(assignable.body.items.map((u: { id: string }) => u.id)).not.toContain(victimId);
    const inactive = await api('get', '/users?active=false', manager);
    expect(inactive.body.items.map((u: { id: string }) => u.id)).toContain(victimId);

    expect((await api('post', `/users/${victimId}/reactivate`, manager)).status).toBe(204);
    expect((await login(A, created.body.user.username, 'Blue-Harbor-Phrase-5!')).status).toBe(200);
    const actions = (
      await q<{ action: string }>(`SELECT action FROM audit_logs WHERE "entityId" = $1`, [victimId])
    ).map((r) => r.action);
    expect(actions).toEqual(
      expect.arrayContaining(['user.create', 'user.deactivate', 'user.reactivate']),
    );
  });

  /** Test-only trigger: the session revoke with `reason` fails, only for `userId`. */
  async function withFailingRevoke(userId: string, reason: string, run: () => Promise<void>) {
    await owner.query(`
      CREATE OR REPLACE FUNCTION test_fail_staff_revoke() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW."userId" = '${userId}' AND NEW."revokedReason" = '${reason}' THEN
          RAISE EXCEPTION 'forced revoke failure';
        END IF;
        RETURN NEW;
      END $$`);
    await owner.query(`CREATE TRIGGER test_fail_staff_revoke BEFORE UPDATE ON sessions
      FOR EACH ROW EXECUTE FUNCTION test_fail_staff_revoke()`);
    try {
      await run();
    } finally {
      await owner.query(`DROP TRIGGER IF EXISTS test_fail_staff_revoke ON sessions`);
      await owner.query(`DROP FUNCTION IF EXISTS test_fail_staff_revoke()`);
    }
  }

  const liveSessions = async (userId: string) =>
    (await q(`SELECT 1 FROM sessions WHERE "userId" = $1 AND "revokedAt" IS NULL`, [userId]))
      .length;
  const auditCount = async (userId: string, action: string) =>
    (await q(`SELECT 1 FROM audit_logs WHERE "entityId" = $1 AND action = $2`, [userId, action]))
      .length;

  it('rolls the whole deactivation back when the session revoke fails: still active, sessions intact', async () => {
    const created = await api('post', '/users', manager, {
      name: 'Rollback Deactivate',
      username: `rbdeact.${randomUUID().slice(0, 6)}`,
      positionId: A.positions.lead,
      password: 'Amber-Canyon-Phrase-7!',
    });
    const id: string = created.body.user.id;
    await owner.query(`UPDATE users SET "mustChangePassword" = false WHERE id = $1`, [id]);
    const session = await login(A, created.body.user.username, 'Amber-Canyon-Phrase-7!');
    expect(session.status).toBe(200);

    await withFailingRevoke(id, 'user_deactivated', async () => {
      expect((await api('post', `/users/${id}/deactivate`, manager)).status).toBe(500);
    });

    const [row] = await q<{ status: string }>(`SELECT status FROM users WHERE id = $1`, [id]);
    expect(row!.status).toBe('ACTIVE');
    expect(await liveSessions(id)).toBe(1);
    expect(await auditCount(id, 'user.deactivate')).toBe(0);
    const me = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${session.body.accessToken as string}`);
    expect(me.status).toBe(200);

    // Without the forced failure the same call deactivates, revokes and audits together.
    expect((await api('post', `/users/${id}/deactivate`, manager)).status).toBe(204);
    expect(await liveSessions(id)).toBe(0);
    expect(await auditCount(id, 'user.deactivate')).toBe(1);
  });

  it('rolls the whole delete back when the session revoke fails: row, sessions and audit unchanged', async () => {
    const created = await api('post', '/users', manager, {
      name: 'Rollback Delete',
      username: `rbdel.${randomUUID().slice(0, 6)}`,
      positionId: A.positions.lead,
      generateTemporaryPassword: true,
    });
    const id: string = created.body.user.id;
    // A live session WITHOUT a login audit row (a login would count as history and block the
    // delete): inserted directly by the owner role.
    await owner.query(
      `INSERT INTO sessions ("tenantId", "userId", "refreshTokenHash", "expiresAt", "absoluteExpiresAt")
       VALUES ($1, $2, $3, now() + interval '1 day', now() + interval '7 days')`,
      [A.tenantId, id, `test-${randomUUID()}`],
    );
    expect(await liveSessions(id)).toBe(1);

    await withFailingRevoke(id, 'user_deleted', async () => {
      expect((await api('delete', `/users/${id}`, manager)).status).toBe(500);
    });

    const [row] = await q<{ status: string; deletedAt: Date | null }>(
      `SELECT status, "deletedAt" FROM users WHERE id = $1`,
      [id],
    );
    expect(row).toEqual({ status: 'ACTIVE', deletedAt: null });
    expect(await liveSessions(id)).toBe(1);
    expect(await auditCount(id, 'user.delete')).toBe(0);
    expect((await api('get', `/users/${id}`, manager)).status).toBe(200);

    expect((await api('delete', `/users/${id}`, manager)).status).toBe(204);
    expect(await liveSessions(id)).toBe(0);
    expect(await auditCount(id, 'user.delete')).toBe(1);
  });

  it('answers 409 when deleting a person with history and deletes a row created by mistake', async () => {
    // Manages someone.
    const boss = await api('post', '/users', manager, {
      name: 'Boss Person',
      username: `boss.${randomUUID().slice(0, 6)}`,
      email: `boss-${randomUUID().slice(0, 6)}@staff.test`,
      positionId: A.positions.lead,
      generateTemporaryPassword: true,
    });
    await owner.query(`UPDATE users SET "managerId" = $1 WHERE id = $2`, [
      boss.body.user.id,
      plain.id,
    ]);
    const withReports = await api('delete', `/users/${boss.body.user.id}`, manager);
    expect(withReports.status).toBe(409);
    expect(withReports.body.code).toBe('HAS_HISTORY');
    expect(withReports.body.message).toMatch(/Deactivate them instead/);
    await owner.query(`UPDATE users SET "managerId" = $1 WHERE id = $2`, [manager.id, plain.id]);

    // Has recorded activity (a login).
    const worked = await api('post', '/users', manager, {
      name: 'Worked Person',
      username: `worked.${randomUUID().slice(0, 6)}`,
      email: `worked-${randomUUID().slice(0, 6)}@staff.test`,
      positionId: A.positions.lead,
      password: 'Green-Falcon-Phrase-3!',
    });
    await login(A, worked.body.user.username, 'Green-Falcon-Phrase-3!');
    expect((await api('delete', `/users/${worked.body.user.id}`, manager)).status).toBe(409);

    // Created and edited a client.
    const author = await createFixtureUser(owner, A, 'lead', { managerId: manager.id });
    const authored = (await api('post', '/clients', manager, clientBody())).body;
    await owner.query(`UPDATE clients SET "createdBy" = $1 WHERE id = $2`, [
      author.id,
      authored.id,
    ]);
    expect((await api('delete', `/users/${author.id}`, manager)).status).toBe(409);

    // A row created by mistake can be deleted.
    const mistake = await api('post', '/users', manager, {
      name: 'By Mistake',
      username: `oops.${randomUUID().slice(0, 6)}`,
      email: `oops-${randomUUID().slice(0, 6)}@staff.test`,
      positionId: A.positions.lead,
      generateTemporaryPassword: true,
    });
    expect((await api('delete', `/users/${mistake.body.user.id}`, manager)).status).toBe(204);
    expect((await api('get', `/users/${mistake.body.user.id}`, manager)).status).toBe(404);
    // The username and email of the deleted row are released for reuse.
    const reused = await api('post', '/users', manager, {
      name: 'Same Name',
      username: mistake.body.user.username,
      email: mistake.body.user.email,
      positionId: A.positions.lead,
      generateTemporaryPassword: true,
    });
    expect(reused.status).toBe(201);
    expect(reused.body.user.id).not.toBe(mistake.body.user.id);
  });
});

describe('temporary password flow', () => {
  it('forces a password change at first login, then unlocks everything', async () => {
    const created = await api('post', '/users', manager, {
      name: 'Temp Person',
      username: `temp.${randomUUID().slice(0, 6)}`,
      email: `temp-${randomUUID().slice(0, 6)}@staff.test`,
      positionId: A.positions.lead,
      generateTemporaryPassword: true,
    });
    const username: string = created.body.user.username;
    const temporary: string = created.body.temporaryPassword;

    const first = await login(A, username, temporary);
    expect(first.status).toBe(200);
    expect((first.body.user as { mustChangePassword: boolean }).mustChangePassword).toBe(true);
    const token = first.body.accessToken as string;
    const as = (method: 'get' | 'post', path: string) =>
      request(app.getHttpServer())
        [method](`/api/v1${path}`)
        .set('Authorization', `Bearer ${token}`);

    const me = await as('get', '/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.mustChangePassword).toBe(true);
    for (const path of ['/clients', '/users', '/departments', '/roles']) {
      const blocked = await as('get', path);
      expect(blocked.status, path).toBe(403);
      expect(blocked.body.code).toBe('PASSWORD_CHANGE_REQUIRED');
    }

    // Weak, reused and wrong-current passwords are refused.
    const change = (current: string, next: string) =>
      as('post', '/auth/change-password').send({ currentPassword: current, newPassword: next });
    expect((await change(temporary, 'short')).status).toBe(400);
    expect((await change(temporary, 'Password123!')).body.code).toBe('WEAK_PASSWORD');
    expect((await change(temporary, temporary)).status).toBe(400);
    expect((await change('Not-The-Current-1!', 'Brand-New-Phrase-42!')).status).toBe(401);

    const secondSession = await login(A, username, temporary);
    expect((await change(temporary, 'Brand-New-Phrase-42!')).status).toBe(204);

    expect((await as('get', '/clients')).status).toBe(200);
    expect((await as('get', '/auth/me')).body.user.mustChangePassword).toBe(false);
    // The temporary password no longer works; other sessions ended; the new password works.
    expect((await login(A, username, temporary)).status).toBe(401);
    const other = request(app.getHttpServer())
      .get('/api/v1/clients')
      .set('Authorization', `Bearer ${secondSession.body.accessToken as string}`);
    expect((await other).status).toBe(401);
    expect((await login(A, username, 'Brand-New-Phrase-42!')).status).toBe(200);
    const actions = (
      await q<{ action: string }>(`SELECT action FROM audit_logs WHERE "userId" = $1`, [
        created.body.user.id,
      ])
    ).map((r) => r.action);
    expect(actions).toEqual(
      expect.arrayContaining(['auth.password.change', 'auth.password.change.failure']),
    );
  });
});

describe('organization', () => {
  it('lists departments, positions and roles for dropdowns and checks permissions', async () => {
    const departments = await api('get', '/departments', member);
    expect(departments.body.items[0]).toEqual(
      expect.objectContaining({ code: 'OPS', name: 'Operations' }),
    );
    const positions = await api('get', '/positions', member);
    expect(positions.body.items.length).toBe(5);
    expect(positions.body.items[0]).toHaveProperty('designationCode');
    expect((await api('get', '/roles', member)).body.items.length).toBe(5);
    expect((await api('get', '/departments', plain)).status).toBe(403);
    expect(
      (await api('post', '/departments', member, { code: 'FIN', name: 'Finance' })).status,
    ).toBe(403);
  });

  it('creates and updates departments and positions with permanent codes and audit rows', async () => {
    const dept = await api('post', '/departments', manager, {
      code: 'FIN_OPS',
      name: 'Finance Ops',
    });
    expect(dept.status).toBe(201);
    expect(
      (await api('post', '/departments', manager, { code: 'FIN_OPS', name: 'Again' })).status,
    ).toBe(409);
    expect(
      (await api('post', '/departments', manager, { code: 'FIN-2', name: 'Digits' })).status,
    ).toBe(400);
    expect(
      (await api('post', '/departments', manager, { code: 'fin', name: 'Lower' })).status,
    ).toBe(400);
    // The code cannot be changed (strict schema).
    expect(
      (
        await api('patch', `/departments/${dept.body.id}`, manager, {
          name: 'Renamed',
          code: 'NEW',
        })
      ).status,
    ).toBe(400);
    expect(
      (await api('patch', `/departments/${dept.body.id}`, manager, { name: 'Renamed Dept' })).body
        .code,
    ).toBe('FIN_OPS');

    const position = await api('post', '/positions', manager, {
      code: 'FIN-OFFICER',
      name: 'Finance Officer',
      designationCode: 'TL',
      departmentId: dept.body.id,
      roleId: A.roles.lead,
      parentId: A.positions.manager,
    });
    expect(position.status).toBe(201);
    expect(position.body.designationCode).toBe('TL');
    expect(position.body.seesAll).toBe(false); // never settable through the API
    expect(
      (
        await api('post', '/positions', manager, {
          code: 'BAD1',
          name: 'x',
          departmentId: dept.body.id,
          roleId: A.roles.lead,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await api('post', '/positions', manager, {
          code: 'ROLEX',
          name: 'x',
          departmentId: dept.body.id,
          roleId: randomUUID(),
        })
      ).status,
    ).toBe(400);
    const actions = (
      await q<{ action: string }>(
        `SELECT action FROM audit_logs WHERE "tenantId" = $1 AND entity IN ('department', 'position')`,
        [A.tenantId],
      )
    ).map((r) => r.action);
    expect(actions).toEqual(
      expect.arrayContaining(['department.create', 'department.update', 'position.create']),
    );
  });

  it('prevents a position or department from becoming its own descendant', async () => {
    // board > manager > lead > member
    const cycle = await api('patch', `/positions/${A.positions.board}`, manager, {
      name: 'Board',
      departmentId: A.departmentId,
      roleId: A.roles.board,
      parentId: A.positions.member,
    });
    expect(cycle.status).toBe(400);
    expect(cycle.body.code).toBe('ORG_CYCLE');
    const self = await api('patch', `/positions/${A.positions.lead}`, manager, {
      name: 'Lead',
      departmentId: A.departmentId,
      roleId: A.roles.lead,
      parentId: A.positions.lead,
    });
    expect(self.body.code).toBe('ORG_CYCLE');
    const ok = await api('patch', `/positions/${A.positions.plain}`, manager, {
      name: 'Plain',
      departmentId: A.departmentId,
      roleId: A.roles.plain,
      parentId: A.positions.lead,
    });
    expect(ok.status).toBe(200);

    // The database refuses a cycle too (protection against concurrent edits).
    await expect(
      owner.query(`UPDATE org_positions SET "parentPositionId" = $1 WHERE id = $2`, [
        A.positions.member,
        A.positions.board,
      ]),
    ).rejects.toThrow(/its own ancestor/);
    await expect(
      owner.query(`UPDATE users SET "managerId" = $1 WHERE id = $2`, [member.id, board.id]),
    ).rejects.toThrow(/its own ancestor/);
  });
});

describe('row-level security on the new tables', () => {
  const app$ = new pg.Pool({ connectionString: env('DATABASE_URL') });
  let clientA: string;
  let clientB: string;
  let userB: FixtureUser;

  async function asApp<T extends pg.QueryResultRow>(
    tenantId: string | null,
    sql: string,
    params: unknown[] = [],
  ) {
    const c = await app$.connect();
    try {
      await c.query('BEGIN');
      if (tenantId) await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantId]);
      const res = await c.query<T>(sql, params);
      await c.query('COMMIT');
      return res;
    } catch (error) {
      await c.query('ROLLBACK');
      throw error;
    } finally {
      c.release();
    }
  }

  beforeAll(async () => {
    userB = await createFixtureUser(owner, B, 'manager');
    clientA = (await api('post', '/clients', manager, clientBody())).body.id;
    clientB = (await api('post', '/clients', userB, clientBody(), B)).body.id;
    await api('put', `/clients/${clientA}/credentials`, manager, { key: 'mca.id', value: 'x-1' });
    await api('put', `/clients/${clientB}/credentials`, userB, { key: 'mca.id', value: 'x-2' }, B);
  });

  // RLS needs an agent row in tenant A to prove it sees only its own.
  beforeAll(async () => {
    await q(
      `INSERT INTO agents ("tenantId", code, name, address, phone) VALUES ($1, 'AGT-0001', 'RLS agent', 'Somewhere', '1234567890')`,
      [A.tenantId],
    );
  });

  afterAll(async () => {
    await app$.end();
  });

  const TABLES = [
    'code_sequences',
    'organisation_types',
    'compliance_laws',
    'agents',
    'clients',
    'client_directors',
    'client_laws',
    'corporate_clients',
    'individual_clients',
    'client_credentials',
  ];

  it('is enabled and forced with a tenant policy on every new table', async () => {
    const rows = await q<{
      relname: string;
      relrowsecurity: boolean;
      relforcerowsecurity: boolean;
    }>(
      `SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname = ANY($1)`,
      [TABLES],
    );
    expect(rows).toHaveLength(TABLES.length);
    expect(rows.every((r) => r.relrowsecurity && r.relforcerowsecurity)).toBe(true);
    const policies = await q<{ tablename: string }>(
      `SELECT tablename FROM pg_policies WHERE policyname = 'tenant_isolation' AND tablename = ANY($1)`,
      [TABLES],
    );
    expect(policies.map((p) => p.tablename).sort()).toEqual([...TABLES].sort());
  });

  it.each(TABLES)(
    '%s: tenant A sees only its own rows and nothing without a tenant',
    async (table) => {
      const own = await asApp<{ tenantId: string }>(A.tenantId, `SELECT "tenantId" FROM ${table}`);
      expect(own.rows.length).toBeGreaterThan(0);
      expect(own.rows.every((r) => r.tenantId === A.tenantId)).toBe(true);
      const other = await asApp(A.tenantId, `SELECT * FROM ${table} WHERE "tenantId" = $1`, [
        B.tenantId,
      ]);
      expect(other.rowCount).toBe(0);
      const none = await asApp(null, `SELECT * FROM ${table}`);
      expect(none.rowCount).toBe(0);
    },
  );

  it.each(['organisation_types', 'compliance_laws'])(
    '%s: cannot write into another tenant',
    async (table) => {
      await expect(
        asApp(A.tenantId, `INSERT INTO ${table} ("tenantId", key, label) VALUES ($1, 'x', 'x')`, [
          B.tenantId,
        ]),
      ).rejects.toThrow(/row-level security/);
    },
  );

  it('cannot update, delete or issue codes for another tenant', async () => {
    const upd = await asApp(A.tenantId, `UPDATE clients SET name = 'hacked' WHERE id = $1`, [
      clientB,
    ]);
    const del = await asApp(A.tenantId, `DELETE FROM client_credentials WHERE "clientId" = $1`, [
      clientB,
    ]);
    expect(upd.rowCount).toBe(0);
    expect(del.rowCount).toBe(0);
    // next_code_value() works on the CURRENT tenant only.
    const before = (
      await q<{ lastValue: number }>(
        `SELECT "lastValue" FROM code_sequences WHERE "tenantId" = $1 AND kind = 'client'`,
        [B.tenantId],
      )
    )[0]!.lastValue;
    await asApp(A.tenantId, `SELECT next_code_value('client')`);
    const after = (
      await q<{ lastValue: number }>(
        `SELECT "lastValue" FROM code_sequences WHERE "tenantId" = $1 AND kind = 'client'`,
        [B.tenantId],
      )
    )[0]!.lastValue;
    expect(after).toBe(before);
  });

  it('refuses rows that point at another tenant (composite tenant foreign keys)', async () => {
    const cases: [string, unknown[]][] = [
      [
        `INSERT INTO client_directors ("tenantId", "clientId", name) VALUES ($1, $2, 'X')`,
        [A.tenantId, clientB],
      ],
      [
        `INSERT INTO corporate_clients ("tenantId", "clientId", "organisationTypeId") SELECT $1::uuid, $2::uuid, id FROM organisation_types WHERE "tenantId" = $1 LIMIT 1`,
        [A.tenantId, clientB],
      ],
      [
        `INSERT INTO individual_clients ("tenantId", "clientId") VALUES ($1, $2)`,
        [A.tenantId, clientB],
      ],
      [
        `INSERT INTO client_credentials ("tenantId", "clientId", field, ciphertext, iv, "authTag", "keyId") VALUES ($1, $2, 'x.id', '\\x00', '\\x00', '\\x00', 'v1')`,
        [A.tenantId, clientB],
      ],
      [
        `INSERT INTO client_laws ("tenantId", "clientId", "lawId") SELECT $1::uuid, $2::uuid, id FROM compliance_laws WHERE "tenantId" = $3 LIMIT 1`,
        [A.tenantId, clientA, B.tenantId],
      ],
      [
        `INSERT INTO clients ("tenantId", "branchId", "clientCode", "clientType", name, pan) VALUES ($1, $2, 'CLI-8888', 'INDIVIDUAL', 'X', 'AAAAA1111A')`,
        [A.tenantId, B.branchId],
      ],
      [
        `UPDATE corporate_clients SET "organisationTypeId" = (SELECT id FROM organisation_types WHERE "tenantId" = $3 LIMIT 1) WHERE "tenantId" = $1 AND "clientId" = $2`,
        [A.tenantId, clientA, B.tenantId],
      ],
    ];
    for (const [sql, params] of cases) {
      await expect(owner.query(sql, params), sql).rejects.toThrow(/foreign key/);
    }
  });

  it('keeps client codes reserved even if the row is soft-deleted (non-partial unique)', async () => {
    const created = (await api('post', '/clients', manager, clientBody())).body;
    await owner.query(`UPDATE clients SET "deletedAt" = now() WHERE id = $1`, [created.id]);
    await expect(
      owner.query(
        `INSERT INTO clients ("tenantId", "branchId", "clientCode", "clientType", name, pan)
         VALUES ($1, $2, $3, 'INDIVIDUAL', 'Dup', 'ZZZZZ9999Z')`,
        [A.tenantId, A.branchId, created.clientCode],
      ),
    ).rejects.toThrow(/unique|duplicate/i);
  });
});

describe('single domain: the tenant comes only from the token', () => {
  it("ignores tenant ids in headers, query and body: tenant B's token never reads tenant A's client", async () => {
    const created = (await api('post', '/clients', manager, clientBody())).body as { id: string };
    const bUser = await createFixtureUser(owner, B, 'manager');
    const bToken = await tokenFor(B, bUser);
    const asB = (path: string) =>
      request(app.getHttpServer())
        .get(`/api/v1${path}`)
        .set('Authorization', `Bearer ${bToken}`)
        .set('X-Tenant-Id', A.tenantId)
        .set('Host', `${A.firmCode.toLowerCase()}.localhost`);

    expect((await asB(`/clients/${created.id}`)).status).toBe(404);
    expect((await asB(`/clients/${created.id}?tenantId=${A.tenantId}`)).status).toBe(404);
    const list = await asB(`/clients?tenantId=${A.tenantId}`);
    expect(list.status).toBe(200);
    expect(JSON.stringify(list.body)).not.toContain(created.id);

    // A tenantId in a write body is rejected by the strict DTOs.
    const write = await request(app.getHttpServer())
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${bToken}`)
      .send({ ...clientBody(), tenantId: A.tenantId });
    expect(write.status).toBe(400);
  });
});
