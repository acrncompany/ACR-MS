import { randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';
import { ScryptPasswordHasher } from '../../src/modules/auth/data/scrypt-password-hasher.js';

/**
 * Test fixtures written with the OWNER role (it bypasses row-level security), so a spec can build
 * a small company with a reporting hierarchy, roles and permissions without the dev seed.
 */

export const TEST_PASSWORD = 'Correct-Horse-Battery-9!';

/**
 * Inserts a bare tenant row with the owner role. The region fields come from the first reference
 * country (run the reference seed first).
 */
export async function insertTestTenant(
  owner: pg.Pool,
  tenant: { id: string; name: string; firmCode: string },
): Promise<void> {
  const { rowCount } = await owner.query(
    `INSERT INTO tenants (id, name, "legalName", "firmCode", "countryCode", "currencyCode", "timeZone", "dateFormat", "fyStartMonth")
     SELECT $1, $2, $2, $3, c."isoCode", c."currencyCode", c."defaultTimezone", 'dd/MM/yyyy', 1
     FROM (SELECT * FROM countries ORDER BY "isoCode" LIMIT 1) c`,
    [tenant.id, tenant.name, tenant.firmCode],
  );
  if (rowCount !== 1) throw new Error('Run the reference seed first: no countries exist');
}

export interface Fixture {
  tenantId: string;
  /** The Firm ID typed at sign-in (upper case; sign-in accepts any case). */
  firmCode: string;
  branchId: string;
  otherBranchId: string;
  departmentId: string;
  roles: Record<'board' | 'manager' | 'lead' | 'member' | 'plain', string>;
  positions: Record<'board' | 'manager' | 'lead' | 'member' | 'plain', string>;
}

const PERMISSIONS = {
  board: 'ALL',
  manager: [
    'dashboard.view',
    'clients.view',
    'clients.create',
    'clients.edit',
    'clients.deactivate',
    'clients.reveal_credentials',
    'users.view',
    'users.create',
    'users.edit',
    'users.deactivate',
    'organization.view',
    'organization.create',
    'organization.edit',
    'roles.view',
  ],
  lead: [
    'clients.view',
    'clients.edit',
    'clients.reveal_credentials',
    'users.view',
    'users.create',
    'users.edit',
    'users.deactivate',
  ],
  member: ['clients.view', 'users.view'],
  plain: ['dashboard.view'],
} as const;

/** A random Firm ID for a test tenant: T + 11 upper-case hex characters (12 in all). */
export function testFirmCode(): string {
  return `T${randomBytes(6).toString('hex').slice(0, 11).toUpperCase()}`;
}

export async function createFixture(owner: pg.Pool, label: string): Promise<Fixture> {
  const firmCode = testFirmCode();
  const tenantId = randomUUID();
  await insertTestTenant(owner, { id: tenantId, name: `Test ${label} ${firmCode}`, firmCode });
  await owner.query(
    `INSERT INTO tenant_settings ("tenantId", "idleTimeoutMinutes", "sessionMaxDays", "refreshTokenDays")
     VALUES ($1, NULL, 30, 7)`,
    [tenantId],
  );
  const country = (await owner.query<{ id: string }>(`SELECT id FROM countries LIMIT 1`)).rows[0];
  if (!country) throw new Error('Run the dev seed first: no reference countries exist');
  const company = randomUUID();
  await owner.query(
    `INSERT INTO companies (id, "tenantId", name, "countryId", "baseCurrencyCode", "fiscalYearStartMonth", timezone)
     VALUES ($1, $2, 'Test Co', $3, 'INR', 4, 'Asia/Kolkata')`,
    [company, tenantId, country.id],
  );
  const branchId = randomUUID();
  const otherBranchId = randomUUID();
  for (const [id, code] of [
    [branchId, 'MAIN'],
    [otherBranchId, 'OTHER'],
  ] as const) {
    await owner.query(
      `INSERT INTO branches (id, "tenantId", "companyId", code, name, "countryId", timezone)
       VALUES ($1, $2, $3, $4, $4, $5, 'Asia/Kolkata')`,
      [id, tenantId, company, code, country.id],
    );
  }
  const departmentId = randomUUID();
  await owner.query(
    `INSERT INTO org_departments (id, "tenantId", code, name) VALUES ($1, $2, 'OPS', 'Operations')`,
    [departmentId, tenantId],
  );

  const roles = {} as Fixture['roles'];
  for (const key of Object.keys(PERMISSIONS) as (keyof typeof PERMISSIONS)[]) {
    const id = randomUUID();
    roles[key] = id;
    await owner.query(`INSERT INTO roles (id, "tenantId", key, name) VALUES ($1, $2, $3, $3)`, [
      id,
      tenantId,
      key,
    ]);
    const wanted = PERMISSIONS[key];
    await owner.query(
      wanted === 'ALL'
        ? `INSERT INTO role_permissions ("tenantId", "roleId", "permissionId")
           SELECT $1, $2, id FROM permissions`
        : `INSERT INTO role_permissions ("tenantId", "roleId", "permissionId")
           SELECT $1, $2, id FROM permissions WHERE key = ANY($3)`,
      wanted === 'ALL' ? [tenantId, id] : [tenantId, id, [...wanted]],
    );
  }

  const positions = {} as Fixture['positions'];
  const chain: [keyof Fixture['positions'], keyof Fixture['positions'] | null, boolean][] = [
    ['board', null, true],
    ['manager', 'board', false],
    ['lead', 'manager', false],
    ['member', 'lead', false],
    ['plain', 'manager', false],
  ];
  for (const [key, parent, top] of chain) {
    const id = randomUUID();
    positions[key] = id;
    await owner.query(
      `INSERT INTO org_positions (id, "tenantId", "departmentId", "parentPositionId", "roleId", code, name, "seesAll", "allBranches")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)`,
      [
        id,
        tenantId,
        departmentId,
        parent ? positions[parent] : null,
        roles[key],
        key.toUpperCase(),
        `Test ${key}`,
        top,
      ],
    );
  }
  return {
    tenantId,
    firmCode,
    branchId,
    otherBranchId,
    departmentId,
    roles,
    positions,
  };
}

export interface FixtureUser {
  id: string;
  /** The sign-in name (lower case). */
  username: string;
  /** Contact only (null with `email: null`); never used to sign in. */
  email: string | null;
}

/** Creates a user the way the API does: username, role and branch access. */
export async function createFixtureUser(
  owner: pg.Pool,
  f: Fixture,
  position: keyof Fixture['positions'],
  options: {
    managerId?: string | null;
    name?: string;
    status?: 'ACTIVE' | 'DISABLED';
    password?: string;
    username?: string;
    email?: string | null;
  } = {},
): Promise<FixtureUser> {
  const hash = await new ScryptPasswordHasher().hash(options.password ?? TEST_PASSWORD);
  const id = randomUUID();
  const username = options.username ?? `${position}.${randomUUID().slice(0, 8)}`;
  const email = options.email === undefined ? `${username}@fixture.test` : options.email;
  const client = await owner.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [f.tenantId]);
    await client.query(
      `INSERT INTO users (id, "tenantId", email, name, username, "passwordHash", status, "positionId", "managerId", "homeBranchId")
       VALUES ($1, $2, $3, $4, $5, $6, $7::"UserStatus", $8, $9, $10)`,
      [
        id,
        f.tenantId,
        email,
        options.name ?? `Test ${position}`,
        username,
        hash,
        options.status ?? 'ACTIVE',
        f.positions[position],
        options.managerId ?? null,
        f.branchId,
      ],
    );
    await client.query(
      `INSERT INTO user_roles ("tenantId", "userId", "roleId") VALUES ($1, $2, $3)`,
      [f.tenantId, id, f.roles[position]],
    );
    if (position !== 'board') {
      await client.query(
        `INSERT INTO user_branch_access ("tenantId", "userId", "branchId") VALUES ($1, $2, $3)`,
        [f.tenantId, id, f.branchId],
      );
    }
    await client.query('COMMIT');
    return { id, username, email };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/** Lookups the client master needs (a subset of what the dev seed creates). */
export async function createClientLookups(owner: pg.Pool, tenantId: string): Promise<void> {
  for (const [index, [key, label]] of [
    ['pvt-co', 'Pvt Co'],
    ['individual', 'Individual'],
  ].entries()) {
    await owner.query(
      `INSERT INTO organisation_types ("tenantId", code, key, label) VALUES ($1, $2, $3, $4)`,
      [tenantId, `ORG-${String(index + 1).padStart(4, '0')}`, key, label],
    );
  }
  for (const [index, key] of ['MCA', 'TDS', 'GST'].entries()) {
    await owner.query(
      `INSERT INTO compliance_laws ("tenantId", code, key, label) VALUES ($1, $2, $3, $3)`,
      [tenantId, `WRK-${String(index + 1).padStart(4, '0')}`, key],
    );
  }
}

export async function deleteFixtures(owner: pg.Pool, tenantIds: string[]): Promise<void> {
  const client = await owner.connect();
  try {
    // audit_logs is append-only; the owner role lifts the trigger just for this cleanup.
    await client.query(`ALTER TABLE audit_logs DISABLE TRIGGER USER`);
    await client.query(`DELETE FROM audit_logs WHERE "tenantId" = ANY($1)`, [tenantIds]);
    await client.query(`ALTER TABLE audit_logs ENABLE TRIGGER USER`);
    // Work sheet history is append-only too.
    await client.query(`ALTER TABLE work_sheet_history DISABLE TRIGGER USER`);
    await client.query(`DELETE FROM work_sheet_history WHERE "tenantId" = ANY($1)`, [tenantIds]);
    await client.query(`ALTER TABLE work_sheet_history ENABLE TRIGGER USER`);
    for (const table of [
      'work_sheet_works',
      'work_sheets',
      'client_credentials',
      'client_laws',
      'client_directors',
      'corporate_clients',
      'individual_clients',
      'clients',
      'organisation_types',
      'compliance_laws',
      'agents',
      'sessions',
      'user_branch_access',
      'user_roles',
      'role_permissions',
      'users',
      // After users: a login may point at its employee record.
      'person_documents',
      'articles',
      'employees',
      'designations',
      'departments',
      'org_positions',
      'org_departments',
      'roles',
      'branches',
      'companies',
      'code_sequences',
      'code_formats',
      'tenant_settings',
    ]) {
      await client.query(`DELETE FROM ${table} WHERE "tenantId" = ANY($1)`, [tenantIds]);
    }
    await client.query(`DELETE FROM tenants WHERE id = ANY($1)`, [tenantIds]);
  } finally {
    client.release();
  }
}

/**
 * Removes test tenants created through provisioning (every tenant table) and test platform users,
 * with their append-only audit rows. Owner role only: `session_replication_role = replica` skips
 * the FK and append-only triggers for this one transaction.
 */
export async function deleteTenantsCompletely(
  owner: pg.Pool,
  tenantIds: string[],
  platformUserIds: string[] = [],
): Promise<void> {
  const client = await owner.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SET LOCAL session_replication_role = replica`);
    const { rows } = await client.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.columns
       WHERE table_schema = 'public' AND column_name = 'tenantId' AND table_name <> 'platform_audit_logs'`,
    );
    for (const { table_name } of rows) {
      await client.query(`DELETE FROM "${table_name}" WHERE "tenantId" = ANY($1)`, [tenantIds]);
    }
    await client.query(
      `DELETE FROM platform_audit_logs WHERE "tenantId" = ANY($1) OR "actorId" = ANY($2)`,
      [tenantIds, platformUserIds],
    );
    await client.query(`DELETE FROM tenants WHERE id = ANY($1)`, [tenantIds]);
    await client.query(`DELETE FROM platform_sessions WHERE "userId" = ANY($1)`, [platformUserIds]);
    await client.query(`DELETE FROM platform_users WHERE id = ANY($1)`, [platformUserIds]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
