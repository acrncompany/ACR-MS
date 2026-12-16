import { config } from 'dotenv';
import { existsSync } from 'node:fs';
import { isLocalHost, parseDatabaseUrl } from '../../src/core/database/database-url.js';

/**
 * The e2e tests write and delete rows, so they run ONLY against a local scratch database whose
 * name ends with `_test` (acrms_test). backend/.env is loaded first, then backend/.env.test
 * OVERRIDES it (it holds the two test database URLs; copy .env.test.example).
 */
export function loadTestEnv(): void {
  if (!existsSync('.env.test')) {
    throw new Error(
      'backend/.env.test is missing: copy .env.test.example and point both URLs at acrms_test.',
    );
  }
  config({ path: '.env', quiet: true });
  config({ path: '.env.test', override: true, quiet: true });
  assertTestDatabase();
}

/** Throws unless NODE_ENV, DB_TARGET and BOTH database URLs point at a local *_test database. */
export function assertTestDatabase(env: NodeJS.ProcessEnv = process.env): void {
  if (env.NODE_ENV === 'production') {
    throw new Error('Refused: the e2e tests never run with NODE_ENV=production.');
  }
  if (env.DB_TARGET === 'vps') {
    throw new Error('Refused: the e2e tests never run with DB_TARGET=vps.');
  }
  for (const name of ['DATABASE_URL', 'MIGRATION_DATABASE_URL'] as const) {
    const url = env[name];
    if (!url) throw new Error(`Refused: ${name} is not set.`);
    const { host, database } = parseDatabaseUrl(url);
    if (!database.endsWith('_test')) {
      throw new Error(
        `Refused: ${name} points at the database "${database}". The e2e tests run only ` +
          'against a database whose name ends with _test (acrms_test).',
      );
    }
    if (!isLocalHost(host)) {
      throw new Error(`Refused: ${name} points at the host "${host}", not localhost.`);
    }
  }
}
