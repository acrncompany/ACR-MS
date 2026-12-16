import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { resolve } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../generated/prisma/client.js';
import { AppConfig } from '../config/app-config.js';
import { describeDatabaseUrl } from './database-url.js';
import {
  type AppliedMigration,
  compareMigrations,
  localMigrationNames,
  migrationProblem,
} from './migration-check.js';

/**
 * The one raw PrismaClient in the application. It is NOT exported from DatabaseModule:
 * feature code gets either the tenant-scoped PrismaService or, in tenant/admin modules only,
 * SystemPrismaService.
 *
 * DATABASE_URL must connect as the runtime role (acrms_app). Startup fails when the role is a
 * superuser or has BYPASSRLS, because row-level security would then be silently skipped.
 *
 * Startup also logs which database it reached (host, port, name, role; never the password) and
 * refuses to start when the database's migrations differ from the ones this build ships
 * (pending, unknown = database newer than the code, or failed), via `app_migration_state()`.
 */
@Injectable()
export class BasePrismaClient extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Database');

  constructor(private readonly config: AppConfig) {
    super({ adapter: new PrismaPg({ connectionString: config.get('DATABASE_URL') }) });
  }

  async onModuleInit(): Promise<void> {
    this.logger.log(`Connected to ${describeDatabaseUrl(this.config.get('DATABASE_URL'))}`);
    const [role] = await this.$queryRaw<{ rolsuper: boolean; rolbypassrls: boolean }[]>`
      SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`;
    if (!role || role.rolsuper || role.rolbypassrls) {
      throw new Error(
        'DATABASE_URL must use the runtime role acrms_app (no SUPERUSER, no BYPASSRLS). ' +
          'The owner role belongs in MIGRATION_DATABASE_URL only.',
      );
    }
    await this.checkMigrations();
  }

  private async checkMigrations(): Promise<void> {
    const dir = resolve(this.config.get('MIGRATIONS_DIR'));
    let applied: AppliedMigration[] = [];
    try {
      applied = await this.$queryRaw<AppliedMigration[]>`
        SELECT migration_name, finished, rolled_back FROM app_migration_state()`;
    } catch (error) {
      // 42883: the function does not exist yet, i.e. its own migration is still pending.
      if (!/42883|app_migration_state\(\) does not exist/.test(String(error))) throw error;
    }
    const problem = migrationProblem(compareMigrations(localMigrationNames(dir), applied));
    if (problem) throw new Error(problem);
    this.logger.log(`Migrations up to date (${applied.length} applied)`);
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
