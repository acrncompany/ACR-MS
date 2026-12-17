import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../../generated/prisma/client.js';
import { ScryptPasswordHasher } from '../../../modules/auth/data/scrypt-password-hasher.js';
import {
  activePasswordPolicy,
  passwordProblems,
  type PasswordPolicyMode,
} from '../../../modules/auth/domain/password-policy.js';
import { PLATFORM_USERNAME_PATTERN } from '../../../modules/platform/domain/platform.contracts.js';

/**
 * TESTING MODE ONLY. The platform admin the global seed upserts when SEED_PLATFORM_ADMIN=true.
 * Off by default: without that flag the seed never touches platform_users.
 */
export interface SeedPlatformAdminConfig {
  username: string;
  password: string;
  name: string;
}

export const SEED_PLATFORM_ADMIN_DEFAULTS: SeedPlatformAdminConfig = {
  username: 'admin',
  password: 'admin@123',
  name: 'Administrator',
};

/**
 * Reads SEED_PLATFORM_ADMIN and SEED_PLATFORM_ADMIN_USERNAME|PASSWORD|NAME. Returns null unless
 * SEED_PLATFORM_ADMIN is exactly `true` (case-insensitive). Throws on an invalid username or a
 * password the ACTIVE policy (PASSWORD_POLICY) refuses, so the default `admin@123` needs
 * PASSWORD_POLICY=relaxed. Never logs the password.
 */
export function readSeedPlatformAdminConfig(
  env: NodeJS.ProcessEnv = process.env,
  mode: PasswordPolicyMode = activePasswordPolicy(env),
): SeedPlatformAdminConfig | null {
  if (env.SEED_PLATFORM_ADMIN?.trim().toLowerCase() !== 'true') return null;
  const pick = (value: string | undefined, fallback: string) => value?.trim() || fallback;
  const config: SeedPlatformAdminConfig = {
    username: pick(env.SEED_PLATFORM_ADMIN_USERNAME, SEED_PLATFORM_ADMIN_DEFAULTS.username)
      .toLowerCase(),
    // Not trimmed: spaces may be part of a password.
    password: env.SEED_PLATFORM_ADMIN_PASSWORD || SEED_PLATFORM_ADMIN_DEFAULTS.password,
    name: pick(env.SEED_PLATFORM_ADMIN_NAME, SEED_PLATFORM_ADMIN_DEFAULTS.name),
  };
  if (!PLATFORM_USERNAME_PATTERN.test(config.username)) {
    throw new Error(
      'SEED_PLATFORM_ADMIN_USERNAME: 3 to 64 lower-case letters, digits, ".", "_" or "-" (no "@").',
    );
  }
  const problems = passwordProblems(
    config.password,
    { username: config.username, name: config.name },
    mode,
  );
  if (problems.length) {
    throw new Error(
      `SEED_PLATFORM_ADMIN_PASSWORD is refused by PASSWORD_POLICY=${mode}: ${problems.join('; ')}. ` +
        'Use a stronger password, or PASSWORD_POLICY=relaxed for testing.',
    );
  }
  return config;
}

export interface SeedPlatformAdminResult {
  username: string;
  created: boolean;
  revokedSessions: number;
}

/**
 * Idempotent upsert of the testing platform admin, as the OWNER role, in ONE transaction with its
 * platform_audit_logs row (`platform.user.seed`, never the password). A new user is created; an
 * existing one (same username) gets the configured password and name back, is re-activated and
 * unlocked, and its open platform sessions are revoked. mustChangePassword is false.
 */
export async function seedPlatformAdmin(
  ownerUrl: string,
  config: SeedPlatformAdminConfig,
): Promise<SeedPlatformAdminResult> {
  const passwordHash = await new ScryptPasswordHasher().hash(config.password);
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: ownerUrl }) });
  try {
    return await db.$transaction(async (tx) => {
      const now = new Date();
      const existing = await tx.platformUser.findUnique({
        where: { username: config.username },
        select: { id: true },
      });
      const fields = {
        name: config.name,
        passwordHash,
        isActive: true,
        mustChangePassword: false,
        failedLogins: 0,
        lockedUntil: null,
      };
      const user = existing
        ? await tx.platformUser.update({ where: { id: existing.id }, data: fields })
        : await tx.platformUser.create({ data: { ...fields, username: config.username } });
      const revoked = existing
        ? await tx.platformSession.updateMany({
            where: { userId: user.id, revokedAt: null },
            data: { revokedAt: now, revokedReason: 'password_reset_by_seed' },
          })
        : { count: 0 };
      await tx.platformAuditLog.create({
        data: {
          actorId: null,
          action: 'platform.user.seed',
          targetType: 'platform_user',
          targetId: user.id,
          after: {
            username: config.username,
            created: !existing,
            revokedSessions: revoked.count,
            via: 'seed',
          },
        },
      });
      return { username: config.username, created: !existing, revokedSessions: revoked.count };
    });
  } finally {
    await db.$disconnect();
  }
}
