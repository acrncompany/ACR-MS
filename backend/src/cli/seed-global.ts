/**
 * Global reference seed: `node dist/cli/seed-global.js` (server: `docker compose run --rm migrate
 * node dist/cli/seed-global.js`; local: `npx prisma db seed`). Upserts currencies, geography,
 * permissions and plans only; safe to re-run and allowed in production. Connects as the OWNER
 * role (MIGRATION_DATABASE_URL). Never creates a tenant or a user.
 */
import 'dotenv/config';
import { describeDatabaseUrl } from '../core/database/database-url.js';
import { seedGlobalReferenceData } from '../core/database/seed/seed-global.js';

async function main(): Promise<void> {
  const url = process.env.MIGRATION_DATABASE_URL;
  if (!url) throw new Error('MIGRATION_DATABASE_URL (the owner role) is required for the seed.');
  console.log(`Global seed into ${describeDatabaseUrl(url)}`);
  const result = await seedGlobalReferenceData(url);
  console.log('Global reference data is up to date:', result);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
