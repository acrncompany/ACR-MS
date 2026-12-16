/**
 * Runs before the e2e suite (`npm run test:e2e`): refuses anything but a local *_test database,
 * creates it when missing (owner role, through the `postgres` maintenance database), lets the
 * runtime role connect, applies every migration with `prisma migrate deploy` and loads the global
 * reference seed. Safe to re-run.
 */
import { execFileSync } from 'node:child_process';
import pg from 'pg';
import { parseDatabaseUrl } from '../../src/core/database/database-url.js';
import { seedGlobalReferenceData } from '../../src/core/database/seed/seed-global.js';
import { loadTestEnv } from './test-db-guard.js';

async function main(): Promise<void> {
  loadTestEnv();
  const ownerUrl = process.env.MIGRATION_DATABASE_URL!;
  const { database } = parseDatabaseUrl(ownerUrl);
  const appRole = parseDatabaseUrl(process.env.DATABASE_URL!).user;

  const maintenance = new URL(ownerUrl);
  maintenance.pathname = '/postgres';
  maintenance.search = '';
  const admin = new pg.Client({ connectionString: maintenance.toString() });
  await admin.connect();
  try {
    const { rowCount } = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [
      database,
    ]);
    if (!rowCount) {
      await admin.query(`CREATE DATABASE ${pg.escapeIdentifier(database)}`);
      console.log(`Created the test database ${database}`);
    }
    await admin.query(
      `GRANT CONNECT ON DATABASE ${pg.escapeIdentifier(database)} TO ${pg.escapeIdentifier(appRole)}`,
    );
  } finally {
    await admin.end();
  }

  // prisma.config.ts reads MIGRATION_DATABASE_URL; dotenv there does not override this value.
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
    stdio: ['ignore', 'ignore', 'inherit'],
    env: process.env,
    shell: process.platform === 'win32',
  });
  await seedGlobalReferenceData(ownerUrl);
  console.log(`Test database ${database} is migrated and seeded.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
