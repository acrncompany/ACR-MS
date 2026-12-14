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
  method: 'get' | 'post' | 'put' | 'patch' | 'delete',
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
  A = await createFixture(owner, 'ag-a', BASE_DOMAIN);
  B = await createFixture(owner, 'ag-b', BASE_DOMAIN);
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

describe('Agents master', () => {
  const agent = {
    name: 'Ravi Kumar',
    address: '12 Market Road, Kochi',
    phone: '+91 98765 43210',
    email: '',
  };

  it('needs clients.view / clients.create', async () => {
    expect((await api('get', '/agents', plain)).status).toBe(403);
    expect((await api('post', '/agents', plain, agent)).status).toBe(403);
  });

  it('issues permanent codes, edits details only, and rejects unknown keys', async () => {
    const created = await api('post', '/agents', board, agent);
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ code: 'AGT-0001', name: 'Ravi Kumar', email: null });

    const second = await api('post', '/agents', board, { ...agent, name: 'Anu Mathew' });
    expect(second.body.code).toBe('AGT-0002');

    expect((await api('post', '/agents', board, { ...agent, code: 'X-1' })).status).toBe(400);
    expect((await api('post', '/agents', board, { ...agent, tenantId: B.tenantId })).status).toBe(
      400,
    );
    expect((await api('post', '/agents', board, { ...agent, phone: 'abc' })).status).toBe(400);

    const id = (created.body as { id: string }).id;
    const edited = await api('patch', `/agents/${id}`, board, { ...agent, phone: '04842345678' });
    expect(edited.status).toBe(200);
    expect(edited.body).toMatchObject({ code: 'AGT-0001', phone: '04842345678' });

    const search = await api('get', '/agents?q=anu', board);
    expect((search.body as { total: number }).total).toBe(1);
    const options = await api('get', '/agents/options', board);
    expect((options.body as { name: string }[]).map((o) => o.name)).toEqual([
      'Anu Mathew',
      'Ravi Kumar',
    ]);
  });

  it('writes the audit rows in the same transaction', async () => {
    const rows = await q<{ action: string }>(
      `SELECT action FROM audit_logs WHERE "tenantId" = $1 AND action LIKE 'agent.%' ORDER BY "createdAt"`,
      [A.tenantId],
    );
    expect(rows.map((r) => r.action)).toEqual(['agent.create', 'agent.create', 'agent.update']);
  });

  it('keeps tenants apart and the code immutable in the database', async () => {
    expect(
      ((await api('get', '/agents', boardB, undefined, B)).body as { total: number }).total,
    ).toBe(0);
    await expect(
      q(`UPDATE agents SET code = 'AGT-9999' WHERE "tenantId" = $1`, [A.tenantId]),
    ).rejects.toThrow(/permanent/);
  });
});
