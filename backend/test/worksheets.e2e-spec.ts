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
 * Work sheets against the real database and HTTP stack: one or more works per sheet, the stage
 * workflow re-checked on the server, hierarchy visibility, append-only history, audit and RLS.
 */

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be set for the integration tests`);
  return value;
}

const BASE_DOMAIN = process.env.TENANT_BASE_DOMAIN ?? 'localhost';
const owner = new pg.Pool({ connectionString: env('MIGRATION_DATABASE_URL') });
const appPool = new pg.Pool({ connectionString: env('DATABASE_URL') });

let app: INestApplication;
let A: Fixture;
let B: Fixture;
let board: FixtureUser;
let boardB: FixtureUser;
let ops: FixtureUser;
let tl: FixtureUser;
let tm: FixtureUser;
let otherTm: FixtureUser;
let finance: FixtureUser;
let outsider: FixtureUser;
let clientId: string;
let clientB: string;
let works: string[];
let workB: string;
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
  method: 'get' | 'post' | 'patch',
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

/** A role with these permissions, a position with this code under `parent`, and one user. */
async function personIn(
  f: Fixture,
  code: string,
  parentPositionId: string,
  managerId: string,
  permissions: string[],
): Promise<{ user: FixtureUser; positionId: string }> {
  const roleId = randomUUID();
  await q(`INSERT INTO roles (id, "tenantId", key, name) VALUES ($1, $2, $3, $3)`, [
    roleId,
    f.tenantId,
    `${code.toLowerCase()}-${roleId.slice(0, 4)}`,
  ]);
  await q(
    `INSERT INTO role_permissions ("tenantId", "roleId", "permissionId")
     SELECT $1, $2, id FROM permissions WHERE key = ANY($3)`,
    [f.tenantId, roleId, permissions],
  );
  const existing = await q<{ id: string }>(
    `SELECT id FROM org_positions WHERE "tenantId" = $1 AND code = $2`,
    [f.tenantId, code],
  );
  let positionId = existing[0]?.id;
  if (!positionId) {
    positionId = randomUUID();
    await q(
      `INSERT INTO org_positions (id, "tenantId", "departmentId", "parentPositionId", "roleId", code, name, "seesAll", "allBranches")
       VALUES ($1, $2, $3, $4, $5, $6, $6, false, false)`,
      [positionId, f.tenantId, f.departmentId, parentPositionId, roleId, code],
    );
  }
  const hash = await new ScryptPasswordHasher().hash(TEST_PASSWORD);
  const id = randomUUID();
  const email = `${code.toLowerCase()}-${id.slice(0, 8)}@fixture.test`;
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [f.tenantId]);
    const n = (await c.query<{ value: number }>(`SELECT next_code_value('employee') AS value`))
      .rows[0]!.value;
    const employeeCode = `EMP-${String(n).padStart(4, '0')}`;
    await c.query(
      `INSERT INTO users (id, "tenantId", email, name, "employeeCode", "passwordHash", "positionId", "managerId", "homeBranchId")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        id,
        f.tenantId,
        email,
        `Test ${code}`,
        employeeCode,
        hash,
        positionId,
        managerId,
        f.branchId,
      ],
    );
    await c.query(`INSERT INTO user_roles ("tenantId", "userId", "roleId") VALUES ($1, $2, $3)`, [
      f.tenantId,
      id,
      roleId,
    ]);
    await c.query(
      `INSERT INTO user_branch_access ("tenantId", "userId", "branchId") VALUES ($1, $2, $3)`,
      [f.tenantId, id, f.branchId],
    );
    await c.query('COMMIT');
    return { user: { id, email, employeeCode }, positionId };
  } catch (error) {
    await c.query('ROLLBACK');
    throw error;
  } finally {
    c.release();
  }
}

async function insertClient(f: Fixture, code: string, pan: string): Promise<string> {
  const id = randomUUID();
  await q(
    `INSERT INTO clients (id, "tenantId", "branchId", "clientCode", name, "clientType", pan)
     VALUES ($1, $2, $3, $4, $4, 'INDIVIDUAL', $5)`,
    [id, f.tenantId, f.branchId, code, pan],
  );
  return id;
}

beforeAll(async () => {
  process.env.THROTTLE_LOGIN_LIMIT = '10000';
  process.env.THROTTLE_REFRESH_LIMIT = '10000';
  process.env.THROTTLE_DEFAULT_LIMIT = '10000';
  A = await createFixture(owner, 'ws-a', BASE_DOMAIN);
  B = await createFixture(owner, 'ws-b', BASE_DOMAIN);
  for (const f of [A, B]) await createClientLookups(owner, f.tenantId);
  board = await createFixtureUser(owner, A, 'board');
  boardB = await createFixtureUser(owner, B, 'board');

  const opsP = await personIn(A, 'OPS_MGR', A.positions.board, board.id, [
    'worksheet.view',
    'worksheet.plan',
    'worksheet.approve',
    'worksheet.reassign',
    'worksheet.retarget',
  ]);
  ops = opsP.user;
  const tlP = await personIn(A, 'FIN_OFFICER', opsP.positionId, ops.id, [
    'worksheet.view',
    'worksheet.allocate',
    'worksheet.finalize',
    'worksheet.document',
  ]);
  tl = tlP.user;
  tm = (
    await personIn(A, 'FIN_EXEC', tlP.positionId, tl.id, ['worksheet.view', 'worksheet.execute'])
  ).user;
  // A Team Member of another lead: must not see the sheets of this team.
  const otherTl = (await personIn(A, 'FIN_OFFICER', opsP.positionId, ops.id, ['worksheet.view']))
    .user;
  otherTm = (await personIn(A, 'FIN_EXEC', tlP.positionId, otherTl.id, ['worksheet.view'])).user;
  finance = (
    await personIn(A, 'FIN_ACCOUNTS', A.positions.board, board.id, [
      'worksheet.view',
      'worksheet.create',
      'worksheet.deliver',
      'clients.view',
    ])
  ).user;
  outsider = await createFixtureUser(owner, A, 'plain', { managerId: board.id });

  clientId = await insertClient(A, 'CLI-0001', 'ABCPE1234F');
  clientB = await insertClient(B, 'CLI-0001', 'ABCPE1234F');
  works = (
    await q<{ id: string }>(`SELECT id FROM compliance_laws WHERE "tenantId" = $1 ORDER BY code`, [
      A.tenantId,
    ])
  ).map((r) => r.id);
  workB = (
    await q<{ id: string }>(`SELECT id FROM compliance_laws WHERE "tenantId" = $1 LIMIT 1`, [
      B.tenantId,
    ])
  )[0]!.id;

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication();
  configureApp(app, app.get(AppConfig));
  await app.init();
});

afterAll(async () => {
  await app.close();
  await deleteFixtures(owner, [A.tenantId, B.tenantId]);
  await owner.end();
  await appPool.end();
});

describe('work sheets', () => {
  let sheetId: string;

  it('serves the workflow and needs worksheet.view', async () => {
    const res = await api('get', '/worksheets/workflow', finance);
    expect(res.status).toBe(200);
    expect(res.body.firstStage).toBe('intake');
    expect(res.body.checklist.length).toBeGreaterThan(0);
    expect((await api('get', '/worksheets', outsider)).status).toBe(403);
  });

  it('creates a sheet with one or more works, a permanent Work No. and a create entry', async () => {
    const body = { clientId, workIds: [works[0], works[2]], receivedDate: '2026-12-01' };
    expect((await api('post', '/worksheets', tm, body)).status).toBe(403);
    expect((await api('post', '/worksheets', finance, { ...body, workIds: [] })).status).toBe(400);
    expect(
      (await api('post', '/worksheets', finance, { ...body, workIds: [works[0], works[0]] }))
        .status,
    ).toBe(400);
    for (const extra of [{ workNo: 'WS-9' }, { tenantId: B.tenantId }, { stage: 'closed' }]) {
      expect((await api('post', '/worksheets', finance, { ...body, ...extra })).status).toBe(400);
    }
    // A work of another tenant is an unknown reference.
    expect((await api('post', '/worksheets', finance, { ...body, workIds: [workB] })).status).toBe(
      400,
    );

    const res = await api('post', '/worksheets', finance, body);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      workNo: 'WS-0001',
      stage: 'intake',
      clientId,
      workIds: [works[0], works[2]],
      receivedDate: '2026-12-01',
      createdById: finance.id,
    });
    expect(res.body.history).toHaveLength(1);
    expect(res.body.history[0]).toMatchObject({ kind: 'create', userId: finance.id });
    sheetId = res.body.id;

    const audit = await q(
      `SELECT 1 FROM audit_logs WHERE "tenantId" = $1 AND action = 'worksheet.create' AND "entityId" = $2`,
      [A.tenantId, sheetId],
    );
    expect(audit).toHaveLength(1);
  });

  it('changes the works at intake (replaces the join rows) and keeps at least one', async () => {
    const res = await api('patch', `/worksheets/${sheetId}`, finance, { workIds: [works[1]] });
    expect(res.status).toBe(200);
    expect(res.body.workIds).toEqual([works[1]]);
    expect(res.body.history.at(-1)).toMatchObject({ kind: 'edit' });
    expect((await api('patch', `/worksheets/${sheetId}`, finance, { workIds: [] })).status).toBe(
      400,
    );
    expect((await api('patch', `/worksheets/${sheetId}`, finance, { period: '2026' })).status).toBe(
      400,
    );
    const rows = await q(`SELECT 1 FROM work_sheet_works WHERE "workSheetId" = $1`, [sheetId]);
    expect(rows).toHaveLength(1);
  });

  it('applies hierarchy visibility (hidden sheets are 404)', async () => {
    const ids = async (u: FixtureUser) =>
      ((await api('get', '/worksheets', u)).body.items as { id: string }[]).map((s) => s.id);
    expect(await ids(board)).toContain(sheetId);
    expect(await ids(finance)).toContain(sheetId);
    expect(await ids(tm)).not.toContain(sheetId);
    expect((await api('post', `/worksheets/${sheetId}/actions/finish`, tm, {})).status).toBe(404);
    expect((await api('get', '/worksheets', boardB, undefined, B)).body.items).toHaveLength(0);
  });

  it('runs the workflow with server-side checks', async () => {
    const act = (u: FixtureUser, key: string, body: object = {}) =>
      api('post', `/worksheets/${sheetId}/actions/${key}`, u, body);

    expect((await act(finance, 'submit')).status).toBe(200);
    // Approval needs worksheet.assign (board has every permission), a target date and an ops.
    // Not yet assigned: the Operations Manager cannot even see it.
    expect((await act(ops, 'assign', {})).status).toBe(404);
    expect((await act(board, 'assign', { targetDate: '2026-12-31' })).status).toBe(400);
    expect(
      (await act(board, 'assign', { targetDate: '2026-12-31', assigneeId: tm.id })).status,
    ).toBe(400);
    const assigned = await act(board, 'assign', { targetDate: '2026-12-31', assigneeId: ops.id });
    expect(assigned.status).toBe(200);
    expect(assigned.body).toMatchObject({ stage: 'planning', assignedOpsId: ops.id });

    const candidates = (await api('get', '/worksheets/assignees', ops)).body;
    expect(candidates.tl.map((p: { id: string }) => p.id)).toContain(tl.id);
    expect((await act(ops, 'plan', { assigneeId: tl.id })).status).toBe(200);
    expect((await act(tl, 'allocate', { assigneeId: tm.id })).status).toBe(200);

    // The other team's member still cannot see it; this team's member now can.
    expect((await api('get', '/worksheets', otherTm)).body.items).toHaveLength(0);
    const filing = await api('patch', `/worksheets/${sheetId}`, tm, {
      tax: {
        kind: 'payable',
        amount: 1234.5,
        fy: '2025-26',
        paymentDate: '',
        paymentMode: '',
        receiptDate: '',
        receiptMode: '',
      },
      workIds: [works[0]],
    });
    expect(filing.status).toBe(200);
    expect(filing.body.tax.amount).toBe(1234.5);
    // The work section is closed at execution: the works did not change.
    expect(filing.body.workIds).toEqual([works[1]]);

    expect((await act(tm, 'finish')).status).toBe(200);
    expect((await act(tl, 'rework')).status).toBe(400);
    const back = await act(tl, 'rework', { comment: 'Fix the computation' });
    expect(back.body).toMatchObject({ stage: 'execution', reworkCount: 1 });
    expect(back.body.completion.finished.stamp).toBeNull();
  });

  it('keeps history append-only and audits every change', async () => {
    await expect(
      owner.query(`UPDATE work_sheet_history SET label = 'x' WHERE "workSheetId" = $1`, [sheetId]),
    ).rejects.toThrow(/append-only/);
    await expect(
      owner.query(`DELETE FROM work_sheet_history WHERE "workSheetId" = $1`, [sheetId]),
    ).rejects.toThrow(/append-only/);
    await expect(
      owner.query(`UPDATE work_sheets SET code = 'WS-0099' WHERE id = $1`, [sheetId]),
    ).rejects.toThrow(/permanent/);
    const actions = await q<{ action: string }>(
      `SELECT action FROM audit_logs WHERE "entityId" = $1 ORDER BY "createdAt"`,
      [sheetId],
    );
    expect(actions.map((a) => a.action)).toEqual(
      expect.arrayContaining(['worksheet.create', 'worksheet.update', 'worksheet.action']),
    );
  });

  it('refuses to delete staff who are on work sheets', async () => {
    const del = await request(app.getHttpServer())
      .delete(`/api/v1/users/${tm.id}`)
      .set('Host', A.host)
      .set('Authorization', `Bearer ${await tokenFor(A, board)}`);
    expect(del.status).toBe(409);
    expect(del.body.message).toMatch(/work sheets/);
  });
});

describe('row-level security on the work sheet tables', () => {
  const TABLES = ['work_sheets', 'work_sheet_works', 'work_sheet_history'];

  beforeAll(async () => {
    const res = await api(
      'post',
      '/worksheets',
      boardB,
      { clientId: clientB, workIds: [workB] },
      B,
    );
    expect(res.status).toBe(201);
  });

  async function asApp(tenantId: string | null, sql: string, params: unknown[] = []) {
    const c = await appPool.connect();
    try {
      await c.query('BEGIN');
      if (tenantId) await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantId]);
      const res = await c.query<{ tenantId: string }>(sql, params);
      await c.query('COMMIT');
      return res;
    } catch (error) {
      await c.query('ROLLBACK');
      throw error;
    } finally {
      c.release();
    }
  }

  it('is enabled and forced with a tenant policy', async () => {
    const rows = await q<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname = ANY($1)`,
      [TABLES],
    );
    expect(rows).toHaveLength(TABLES.length);
    expect(rows.every((r) => r.relrowsecurity && r.relforcerowsecurity)).toBe(true);
  });

  it.each(TABLES)('%s: a tenant sees only its own rows', async (table) => {
    const own = await asApp(A.tenantId, `SELECT "tenantId" FROM ${table}`);
    expect(own.rows.length).toBeGreaterThan(0);
    expect(own.rows.every((r) => r.tenantId === A.tenantId)).toBe(true);
    expect((await asApp(null, `SELECT * FROM ${table}`)).rowCount).toBe(0);
  });

  it('the app role cannot rewrite history', async () => {
    await expect(asApp(A.tenantId, `DELETE FROM work_sheet_history`)).rejects.toThrow();
  });
});
