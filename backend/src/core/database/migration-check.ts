import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** One row of `app_migration_state()` (a view of Prisma's `_prisma_migrations`). */
export interface AppliedMigration {
  migration_name: string;
  finished: boolean;
  rolled_back: boolean;
}

export interface MigrationComparison {
  /** In the code, not applied to the database. */
  pending: string[];
  /** Applied to the database, unknown to the code: the database is newer than this build. */
  unknown: string[];
  /** Started and never finished (a failed `migrate deploy`). */
  failed: string[];
}

/** The migration folder names this build ships (each holds a migration.sql). */
export function localMigrationNames(dir: string): string[] {
  return readdirSync(dir)
    .filter((name) => statSync(join(dir, name)).isDirectory())
    .sort();
}

/**
 * Compares the migrations the code ships with the ones the database recorded. A rolled-back row
 * is ignored (Prisma applies that migration again); a finished one counts as applied.
 */
export function compareMigrations(
  local: readonly string[],
  applied: readonly AppliedMigration[],
): MigrationComparison {
  const live = applied.filter((m) => !m.rolled_back);
  const done = new Set(live.filter((m) => m.finished).map((m) => m.migration_name));
  const known = new Set(local);
  return {
    pending: local.filter((name) => !done.has(name)),
    unknown: [...done].filter((name) => !known.has(name)).sort(),
    failed: live
      .filter((m) => !m.finished)
      .map((m) => m.migration_name)
      .sort(),
  };
}

/** Null when the database matches the code, otherwise the message the backend stops with. */
export function migrationProblem(result: MigrationComparison): string | null {
  const lines: string[] = [];
  if (result.failed.length) {
    lines.push(
      `Failed migration(s) in the database: ${result.failed.join(', ')}. ` +
        'Fix the database, then mark it with `prisma migrate resolve`.',
    );
  }
  if (result.unknown.length) {
    lines.push(
      `The database has migration(s) this build does not know: ${result.unknown.join(', ')}. ` +
        'The database is NEWER than the code: deploy the matching backend version.',
    );
  }
  if (result.pending.length) {
    lines.push(
      `Pending migration(s): ${result.pending.join(', ')}. ` +
        'Apply them first (`npx prisma migrate deploy`, on the server `docker compose run --rm migrate`).',
    );
  }
  return lines.length ? `Database schema does not match this build.\n${lines.join('\n')}` : null;
}
