import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppConfig } from '../src/core/config/app-config.js';
import { BasePrismaClient } from '../src/core/database/base-prisma-client.js';
import { PrismaService } from '../src/core/database/prisma.service.js';
import { TenantContext } from '../src/core/tenant/tenant-context.js';
import { insertTestTenant, testFirmCode } from './support/fixtures.js';

/**
 * Proves row-level security isolates tenants at the DATABASE level: the runtime role
 * acrms_app cannot read or write another tenant's rows, even with hand-written SQL that asks
 * for them explicitly.
 */

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be set for the RLS integration test`);
  return value;
}

const owner = new pg.Pool({ connectionString: env('MIGRATION_DATABASE_URL') });
const app = new pg.Pool({ connectionString: env('DATABASE_URL') });

const suffix = randomUUID().slice(0, 8);
const tenantA = { id: randomUUID(), name: `rls-a-${suffix}`, firmCode: testFirmCode() };
const tenantB = { id: randomUUID(), name: `rls-b-${suffix}`, firmCode: testFirmCode() };
const userA = randomUUID();
const userB = randomUUID();
const roleB = randomUUID();
const inviteB = randomUUID();
const tenantC = { id: randomUUID(), name: `rls-c-${suffix}`, firmCode: testFirmCode() };

/** Runs `sql` as acrms_app inside a transaction with app.tenant_id set (or not set). */
async function asApp<T extends pg.QueryResultRow>(
  tenantId: string | null,
  sql: string,
  params: unknown[] = [],
): Promise<pg.QueryResult<T>> {
  const client = await app.connect();
  try {
    await client.query('BEGIN');
    if (tenantId) await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantId]);
    const result = await client.query<T>(sql, params);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

beforeAll(async () => {
  // The owner role bypasses RLS, so it can create fixtures for both tenants.
  for (const t of [tenantA, tenantB]) {
    await insertTestTenant(owner, t);
  }
  await owner.query(
    `INSERT INTO users (id, "tenantId", email, name, username, "passwordHash")
     VALUES ($1, $2, 'a@rls.test', 'A', 'same.name', 'x'), ($3, $4, 'b@rls.test', 'B', 'same.name', 'x')`,
    [userA, tenantA.id, userB, tenantB.id],
  );
  await owner.query(
    `INSERT INTO roles (id, "tenantId", key, name) VALUES ($1, $2, 'rls_role', 'RLS role')`,
    [roleB, tenantB.id],
  );
  await owner.query(
    `INSERT INTO tenant_invites (id, "tenantId", "userId", email, "tokenHash", "expiresAt")
     VALUES ($1, $2, $3, 'b@rls.test', $4, now() + interval '72 hours')`,
    [inviteB, tenantB.id, userB, `hash-${suffix}`],
  );
});

afterAll(async () => {
  const ids = [tenantA.id, tenantB.id, tenantC.id];
  await owner.query(`DELETE FROM tenant_invites WHERE "tenantId" = ANY($1)`, [ids]);
  await owner.query(`DELETE FROM user_roles WHERE "tenantId" = ANY($1)`, [ids]);
  await owner.query(`DELETE FROM roles WHERE "tenantId" = ANY($1)`, [ids]);
  await owner.query(`DELETE FROM users WHERE "tenantId" = ANY($1)`, [ids]);
  await owner.query(`DELETE FROM tenants WHERE id = ANY($1)`, [ids]);
  await Promise.all([owner.end(), app.end()]);
});

describe('row-level security (raw SQL as acrms_app)', () => {
  it('runs as a role that is not superuser and has no BYPASSRLS', async () => {
    const { rows } = await app.query<{ rolsuper: boolean; rolbypassrls: boolean }>(
      `SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`,
    );
    expect(rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
  });

  it("returns only tenant A's rows from an unfiltered SELECT", async () => {
    const { rows } = await asApp<{ id: string; tenantId: string }>(
      tenantA.id,
      `SELECT id, "tenantId" FROM users`,
    );
    expect(rows.map((r) => r.id)).toContain(userA);
    expect(rows.map((r) => r.id)).not.toContain(userB);
    expect(rows.every((r) => r.tenantId === tenantA.id)).toBe(true);
  });

  it("cannot read tenant B's rows even when asking for them explicitly", async () => {
    const byTenant = await asApp(tenantA.id, `SELECT * FROM users WHERE "tenantId" = $1`, [
      tenantB.id,
    ]);
    const byId = await asApp(tenantA.id, `SELECT * FROM users WHERE id = $1`, [userB]);
    const tenantRow = await asApp(tenantA.id, `SELECT * FROM tenants WHERE id = $1`, [tenantB.id]);
    expect(byTenant.rowCount).toBe(0);
    expect(byId.rowCount).toBe(0);
    expect(tenantRow.rowCount).toBe(0);
  });

  it('returns nothing when app.tenant_id is not set (fails closed)', async () => {
    const users = await asApp(null, `SELECT * FROM users WHERE id = ANY($1)`, [[userA, userB]]);
    const tenants = await asApp(null, `SELECT * FROM tenants WHERE id = ANY($1)`, [
      [tenantA.id, tenantB.id],
    ]);
    expect(users.rowCount).toBe(0);
    expect(tenants.rowCount).toBe(0);
  });

  it('cannot insert a row into tenant B while acting as tenant A', async () => {
    await expect(
      asApp(
        tenantA.id,
        `INSERT INTO users ("tenantId", email, name, username, "passwordHash") VALUES ($1, 'x@rls.test', 'X', 'x.rls', 'x')`,
        [tenantB.id],
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("cannot update or delete tenant B's rows", async () => {
    const updated = await asApp(tenantA.id, `UPDATE users SET name = 'hacked' WHERE id = $1`, [
      userB,
    ]);
    const deleted = await asApp(tenantA.id, `DELETE FROM users WHERE id = $1`, [userB]);
    expect(updated.rowCount).toBe(0);
    expect(deleted.rowCount).toBe(0);
    const { rows } = await owner.query(`SELECT name FROM users WHERE id = $1`, [userB]);
    expect(rows[0].name).toBe('B');
  });

  it('resolves a tenant by Firm ID (any case) before login through the SECURITY DEFINER function only', async () => {
    for (const typed of [
      tenantB.firmCode,
      tenantB.firmCode.toLowerCase(),
      ` ${tenantB.firmCode} `,
    ]) {
      const { rows } = await asApp<{ id: string }>(
        null,
        `SELECT id FROM resolve_tenant_by_firm_code($1)`,
        [typed],
      );
      expect(rows).toEqual([{ id: tenantB.id }]);
    }
  });

  it('keeps usernames lower case and unique per tenant only', async () => {
    // Both tenants have "same.name" (beforeAll): the same username in two firms is fine.
    await expect(
      owner.query(
        `INSERT INTO users ("tenantId", name, username, "passwordHash") VALUES ($1, 'Y', 'same.name', 'x')`,
        [tenantA.id],
      ),
    ).rejects.toThrow(/duplicate key/);
    await expect(
      owner.query(
        `INSERT INTO users ("tenantId", name, username, "passwordHash") VALUES ($1, 'Y', 'Upper.Case', 'x')`,
        [tenantA.id],
      ),
    ).rejects.toThrow(/users_username_check/);
  });

  it('blocks UPDATE and DELETE on audit_logs for the runtime role', async () => {
    await expect(asApp(tenantA.id, `UPDATE audit_logs SET action = 'x'`)).rejects.toThrow(
      /permission denied/,
    );
    await expect(asApp(tenantA.id, `DELETE FROM audit_logs`)).rejects.toThrow(/permission denied/);
  });
});

describe('platform tables and tenant provisioning (Phase 1 schema)', () => {
  it("cannot read tenant B's invites while acting as tenant A", async () => {
    const asA = await asApp(tenantA.id, `SELECT id FROM tenant_invites WHERE id = $1`, [inviteB]);
    const asB = await asApp(tenantB.id, `SELECT id FROM tenant_invites WHERE id = $1`, [inviteB]);
    const none = await asApp(null, `SELECT id FROM tenant_invites`);
    expect(asA.rowCount).toBe(0);
    expect(asB.rowCount).toBe(1);
    expect(none.rowCount).toBe(0);
  });

  it('inserts a tenant only when app.tenant_id is the new tenant (no RLS bypass)', async () => {
    const insert = `INSERT INTO tenants (id, name, "legalName", "firmCode", "countryCode", "currencyCode", "timeZone", "dateFormat", "fyStartMonth")
      SELECT $1, 'C', 'C', $2, c."isoCode", c."currencyCode", c."defaultTimezone", 'dd/MM/yyyy', 1
      FROM (SELECT * FROM countries ORDER BY "isoCode" LIMIT 1) c`;
    await expect(asApp(tenantA.id, insert, [tenantC.id, tenantC.firmCode])).rejects.toThrow(
      /row-level security/,
    );
    const created = await asApp(tenantC.id, insert, [tenantC.id, tenantC.firmCode]);
    expect(created.rowCount).toBe(1);
  });

  it('refuses invalid Firm IDs', async () => {
    for (const code of ['AB', 'acr', 'A-B1', 'A B1', 'X'.repeat(13)]) {
      await expect(
        insertTestTenant(owner, { id: randomUUID(), name: 'bad', firmCode: code }),
      ).rejects.toThrow(/tenants_firmCode_check/);
    }
  });

  it('never lets a Firm ID change (trigger), even for the owner role', async () => {
    await expect(
      owner.query(`UPDATE tenants SET "firmCode" = $1 WHERE id = $2`, [testFirmCode(), tenantA.id]),
    ).rejects.toThrow(/firmCode is permanent/);
  });

  it('lists every tenant through platform_list_tenants only', async () => {
    const plain = await asApp(null, `SELECT id FROM tenants WHERE id = ANY($1)`, [
      [tenantA.id, tenantB.id],
    ]);
    const { rows } = await asApp<{ id: string; userCount: string }>(
      null,
      `SELECT id, "userCount" FROM platform_list_tenants($1, NULL, 200, 0)`,
      [suffix],
    );
    expect(plain.rowCount).toBe(0);
    expect(rows.map((r) => r.id)).toEqual(expect.arrayContaining([tenantA.id, tenantB.id]));
    expect(rows.find((r) => r.id === tenantA.id)?.userCount).toBe('1');
  });

  it('keeps platform_audit_logs append-only and plans read-only for the runtime role', async () => {
    await expect(asApp(null, `UPDATE platform_audit_logs SET action = 'x'`)).rejects.toThrow(
      /permission denied/,
    );
    await expect(asApp(null, `DELETE FROM platform_audit_logs`)).rejects.toThrow(
      /permission denied/,
    );
    await expect(
      asApp(null, `INSERT INTO plans (code, name) VALUES ('RLS_TEST', 'x')`),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('composite tenant foreign keys', () => {
  it("rejects a row that points at another tenant's row, even for the owner role", async () => {
    await expect(
      owner.query(`INSERT INTO user_roles ("tenantId", "userId", "roleId") VALUES ($1, $2, $3)`, [
        tenantA.id,
        userA,
        roleB,
      ]),
    ).rejects.toThrow(/foreign key/);
  });
});

describe('PrismaService (tenant-aware client)', () => {
  const config = {
    get: (key: string) => (key === 'MIGRATIONS_DIR' ? 'prisma/migrations' : env('DATABASE_URL')),
  } as unknown as AppConfig;
  const base = new BasePrismaClient(config);
  const tenantContext = new TenantContext();
  const prisma = new PrismaService(base, tenantContext);

  beforeAll(() => base.onModuleInit());
  afterAll(() => base.$disconnect());

  it("sees only the current tenant's users", async () => {
    const ids = await tenantContext.run(tenantA.id, async () =>
      (await prisma.client.user.findMany({ select: { id: true } })).map((u) => u.id),
    );
    expect(ids).toContain(userA);
    expect(ids).not.toContain(userB);
  });

  it('returns nothing for a raw query for tenant B inside tx() as tenant A', async () => {
    const rows = await tenantContext.run(tenantA.id, () =>
      prisma.tx(
        (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM users WHERE id = ${userB}::uuid`,
      ),
    );
    expect(rows).toEqual([]);
  });

  it('refuses to start when DATABASE_URL is the owner role', async () => {
    const ownerConfig = {
      get: (key: string) =>
        key === 'MIGRATIONS_DIR' ? 'prisma/migrations' : env('MIGRATION_DATABASE_URL'),
    } as unknown as AppConfig;
    const ownerBase = new BasePrismaClient(ownerConfig);
    await expect(ownerBase.onModuleInit()).rejects.toThrow(/acrms_app/);
    await ownerBase.$disconnect();
  });
});
