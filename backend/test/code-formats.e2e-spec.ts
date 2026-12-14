import 'reflect-metadata';
import 'dotenv/config';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { AppConfig } from '../src/core/config/app-config.js';
import {
  TEST_PASSWORD,
  createFixture,
  createFixtureUser,
  deleteFixtures,
  type Fixture,
  type FixtureUser,
} from './support/fixtures.js';

/**
 * End-to-end tests of Format Config (editable permanent code formats) against the real
 * database and HTTP stack: permissions, permanent codes, references, tenant isolation and audit.
 */

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be set for the integration tests`);
  return value;
}

const BASE_DOMAIN = process.env.TENANT_BASE_DOMAIN ?? 'localhost';
const owner = new pg.Pool({ connectionString: env('MIGRATION_DATABASE_URL') });

let app: INestApplication;
let A: Fixture;
let B: Fixture;
let board: FixtureUser;
let boardB: FixtureUser;
let plain: FixtureUser;
const tokens = new Map<string, string>();

async function tokenFor(f: Fixture, user: FixtureUser): Promise<string> {
  const cached = tokens.get(user.id);
  if (cached) return cached;
  const res = await request(app.getHttpServer())
    .post('/api/v1/auth/login')
    .set('Host', f.host)
    .send({ email: user.email, password: TEST_PASSWORD });
  expect(res.status).toBe(200);
  const token = (res.body as { accessToken: string }).accessToken;
  tokens.set(user.id, token);
  return token;
}

async function api(
  method: 'get' | 'post' | 'put' | 'delete',
  path: string,
  user: FixtureUser,
  body?: unknown,
  f: Fixture = A,
): Promise<request.Response> {
  const req = request(app.getHttpServer())
    [method](`/api/v1${path}`)
    .set('Host', f.host)
    .set('Authorization', `Bearer ${await tokenFor(f, user)}`);
  return body === undefined ? req : req.send(body as object);
}

const q = async <T extends pg.QueryResultRow>(sql: string, params: unknown[] = []): Promise<T[]> =>
  (await owner.query<T>(sql, params)).rows;

beforeAll(async () => {
  process.env.THROTTLE_LOGIN_LIMIT = '10000';
  process.env.THROTTLE_REFRESH_LIMIT = '10000';
  process.env.THROTTLE_DEFAULT_LIMIT = '10000';
  A = await createFixture(owner, 'fc-a', BASE_DOMAIN);
  B = await createFixture(owner, 'fc-b', BASE_DOMAIN);
  board = await createFixtureUser(owner, A, 'board');
  boardB = await createFixtureUser(owner, B, 'board');
  plain = await createFixtureUser(owner, A, 'plain', { managerId: board.id });
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication();
  configureApp(app, app.get(AppConfig));
  await app.init();
});

afterAll(async () => {
  await app.close();
  await deleteFixtures(owner, [A.tenantId, B.tenantId]);
  await owner.end();
});

describe('Format Config', () => {
  it('requires settings.view / settings.edit', async () => {
    expect((await api('get', '/code-formats', plain)).status).toBe(403);
    expect(
      (await api('put', '/code-formats/work', plain, { prefix: 'W-', digits: 3 })).status,
    ).toBe(403);
  });

  it('lists defaults, applies a new format only to new codes, and resets', async () => {
    const list = await api('get', '/code-formats', board);
    expect(list.status).toBe(200);
    expect(
      (list.body as { key: string; nextCode: string }[]).find((e) => e.key === 'worksheet')
        ?.nextCode,
    ).toBe('WS-0001');
    const work = (list.body as { key: string; nextCode: string; custom: boolean }[]).find(
      (e) => e.key === 'work',
    );
    expect(work).toMatchObject({ nextCode: 'WRK-0001', custom: false });

    const old = await api('post', '/works', board, { name: 'Alpha' });
    expect(old.body.code).toBe('WRK-0001');

    const saved = await api('put', '/code-formats/work', board, { prefix: 'law_', digits: 6 });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ prefix: 'LAW_', digits: 6, nextCode: 'LAW_000002' });

    const fresh = await api('post', '/works', board, { name: 'Beta' });
    expect(fresh.body.code).toBe('LAW_000002');
    // The code issued before the change is untouched.
    const codes = await q<{ code: string }>(
      'SELECT code FROM compliance_laws WHERE "tenantId" = $1 AND label IN ($2, $3) ORDER BY code',
      [A.tenantId, 'Alpha', 'Beta'],
    );
    expect(codes.map((r) => r.code)).toEqual(['LAW_000002', 'WRK-0001']);

    const audit = await q(
      `SELECT 1 FROM audit_logs WHERE "tenantId" = $1 AND action = 'code_format.update'`,
      [A.tenantId],
    );
    expect(audit).toHaveLength(1);

    const reset = await api('delete', '/code-formats/work', board);
    expect(reset.status).toBe(200);
    expect(reset.body).toMatchObject({
      prefix: 'WRK-',
      digits: 4,
      custom: false,
      nextCode: 'WRK-0003',
    });
  });

  it('validates input and refuses a prefix another kind already uses', async () => {
    const bad = [
      { prefix: 'a b', digits: 4 },
      { prefix: 'TOOLONGPREFIX1', digits: 4 },
      { prefix: 'X-', digits: 0 },
      { prefix: 'X-', digits: 4, tenantId: 'x' },
    ];
    for (const body of bad) {
      expect((await api('put', '/code-formats/work', board, body)).status).toBe(400);
    }
    expect(
      (await api('put', '/code-formats/nope', board, { prefix: 'X-', digits: 4 })).status,
    ).toBe(400);
    expect((await api('put', '/code-formats/work', board, { prefix: '', digits: 4 })).status).toBe(
      400,
    );
    const clash = await api('put', '/code-formats/work', board, { prefix: 'CLI-', digits: 4 });
    expect(clash.status).toBe(400);
    expect(clash.body.code ?? clash.body.error?.code).toBeDefined();
  });

  it('keeps formats per tenant', async () => {
    await api('put', '/code-formats/client', board, { prefix: 'CUST-', digits: 5 });
    const other = await api('get', '/code-formats', boardB, undefined, B);
    const client = (other.body as { key: string; prefix: string }[]).find(
      (e) => e.key === 'client',
    );
    expect(client?.prefix).toBe('CLI-');
  });
});
