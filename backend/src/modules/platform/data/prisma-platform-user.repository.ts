import { Injectable } from '@nestjs/common';
import { mapIntegrityError } from '../../../core/database/db-errors.js';
import { SystemPrismaService } from '../../../core/database/system-prisma.service.js';
import {
  PlatformAuditEntry,
  PlatformUserEntity,
  PlatformUserRepository,
} from '../domain/platform.contracts.js';
import { auditData } from './prisma-platform-audit.repository.js';

const USER_SELECT = {
  id: true,
  name: true,
  username: true,
  email: true,
  passwordHash: true,
  isActive: true,
  mustChangePassword: true,
  failedLogins: true,
  lockedUntil: true,
} as const;

/** platform_users is global (no tenant, no RLS): the platform module is its only user. */
@Injectable()
export class PrismaPlatformUserRepository extends PlatformUserRepository {
  constructor(private readonly system: SystemPrismaService) {
    super();
  }

  findByLogin(login: string): Promise<PlatformUserEntity | null> {
    const where = login.includes('@') ? { email: login } : { username: login };
    return this.system.client.platformUser.findUnique({ where, select: USER_SELECT });
  }

  findById(id: string): Promise<PlatformUserEntity | null> {
    return this.system.client.platformUser.findUnique({ where: { id }, select: USER_SELECT });
  }

  async recordFailure(
    id: string,
    maxFailures: number,
    lockUntil: Date,
  ): Promise<{ failedLogins: number; lockedNow: boolean }> {
    // One atomic statement: parallel failures cannot lose a count.
    const rows = await this.system.client.$queryRaw<{ failedLogins: number; locked: boolean }[]>`
      UPDATE platform_users
      SET "failedLogins" = "failedLogins" + 1,
          "lockedUntil" = CASE WHEN "failedLogins" + 1 >= ${maxFailures} THEN ${lockUntil} ELSE "lockedUntil" END,
          "updatedAt" = now()
      WHERE id = ${id}::uuid
      RETURNING "failedLogins", ("failedLogins" >= ${maxFailures}) AS locked`;
    const row = rows[0];
    if (!row) return { failedLogins: 0, lockedNow: false };
    if (row.locked) {
      // The count restarts after a lockout, like the tenant accounts.
      await this.system.client.platformUser.update({ where: { id }, data: { failedLogins: 0 } });
    }
    return { failedLogins: row.failedLogins, lockedNow: row.locked };
  }

  async recordSuccess(id: string, now: Date): Promise<void> {
    await this.system.client.platformUser.update({
      where: { id },
      data: { failedLogins: 0, lockedUntil: null, lastLoginAt: now },
    });
  }

  async setPassword(id: string, passwordHash: string, mustChange: boolean): Promise<void> {
    await this.system.client.platformUser.update({
      where: { id },
      data: { passwordHash, mustChangePassword: mustChange, failedLogins: 0, lockedUntil: null },
    });
  }

  async create(
    user: {
      name: string;
      username: string;
      email: string | null;
      passwordHash: string;
      createdBy: string | null;
    },
    audit: PlatformAuditEntry,
  ): Promise<{ id: string }> {
    try {
      return await this.system.client.$transaction(async (tx) => {
        const created = await tx.platformUser.create({ data: user, select: { id: true } });
        await tx.platformAuditLog.create({ data: auditData({ ...audit, targetId: created.id }) });
        return created;
      });
    } catch (error) {
      return mapIntegrityError(error, {
        unique: 'A platform user with this username or email already exists',
        reference: 'Unknown reference',
      });
    }
  }
}
