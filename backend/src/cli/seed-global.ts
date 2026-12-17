/**
 * Global reference seed: `node dist/cli/seed-global.js` (server: `docker compose run --rm migrate
 * node dist/cli/seed-global.js`; local: `npx prisma db seed`). Upserts currencies, geography,
 * permissions and plans only; safe to re-run and allowed in production. Connects as the OWNER
 * role (MIGRATION_DATABASE_URL). Never creates a tenant or a tenant user.
 *
 * TESTING MODE: with SEED_PLATFORM_ADMIN=true it also upserts one platform admin
 * (SEED_PLATFORM_ADMIN_USERNAME / _PASSWORD / _NAME, defaults admin / admin@123 / Administrator).
 * Turn it off before real data.
 */
import 'dotenv/config';
import { describeDatabaseUrl } from '../core/database/database-url.js';
import { seedGlobalReferenceData } from '../core/database/seed/seed-global.js';
import {
  readSeedPlatformAdminConfig,
  seedPlatformAdmin,
} from '../core/database/seed/seed-platform-admin.js';
import { activePasswordPolicy } from '../modules/auth/domain/password-policy.js';

async function main(): Promise<void> {
  const url = process.env.MIGRATION_DATABASE_URL;
  if (!url) throw new Error('MIGRATION_DATABASE_URL (the owner role) is required for the seed.');
  // Validated before anything is written, so a refused password changes nothing.
  const admin = readSeedPlatformAdminConfig();
  console.log(`Global seed into ${describeDatabaseUrl(url)}`);
  const result = await seedGlobalReferenceData(url);
  console.log('Global reference data is up to date:', result);
  if (admin) {
    const seeded = await seedPlatformAdmin(url, admin);
    console.warn(
      `WARNING (TESTING MODE): SEED_PLATFORM_ADMIN=true: platform admin "${seeded.username}" ` +
        `${seeded.created ? 'created' : 'password reset'} (PASSWORD_POLICY=${activePasswordPolicy()}` +
        `${seeded.revokedSessions ? `, ${seeded.revokedSessions} session(s) revoked` : ''}). ` +
        'Set SEED_PLATFORM_ADMIN=false before real data.',
    );
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
