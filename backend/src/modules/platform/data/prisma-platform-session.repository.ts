import { Injectable } from '@nestjs/common';
import { SystemPrismaService } from '../../../core/database/system-prisma.service.js';
import {
  NewPlatformSession,
  PlatformSessionEntity,
  PlatformSessionRepository,
} from '../domain/platform.contracts.js';

const SESSION_SELECT = {
  id: true,
  userId: true,
  expiresAt: true,
  absoluteExpiresAt: true,
  lastUsedAt: true,
  revokedAt: true,
  replacedById: true,
} as const;

/** Thrown inside the rotation transaction to roll it back when another refresh won the race. */
class RotationLost extends Error {}

/** platform_sessions: only refresh-token HASHES; a session ends with revokedAt. */
@Injectable()
export class PrismaPlatformSessionRepository extends PlatformSessionRepository {
  constructor(private readonly system: SystemPrismaService) {
    super();
  }

  create(session: NewPlatformSession): Promise<PlatformSessionEntity> {
    return this.system.client.platformSession.create({ data: session, select: SESSION_SELECT });
  }

  findByTokenHash(hash: string): Promise<PlatformSessionEntity | null> {
    return this.system.client.platformSession.findUnique({
      where: { refreshTokenHash: hash },
      select: SESSION_SELECT,
    });
  }

  async findUsable(
    sessionId: string,
    userId: string,
    now: Date,
  ): Promise<{ mustChangePassword: boolean } | null> {
    const row = await this.system.client.platformSession.findFirst({
      where: {
        id: sessionId,
        userId,
        revokedAt: null,
        expiresAt: { gt: now },
        absoluteExpiresAt: { gt: now },
        user: { isActive: true },
      },
      select: { user: { select: { mustChangePassword: true } } },
    });
    return row ? { mustChangePassword: row.user.mustChangePassword } : null;
  }

  async rotate(
    previousId: string,
    next: NewPlatformSession,
    now: Date,
  ): Promise<PlatformSessionEntity | null> {
    try {
      return await this.system.client.$transaction(async (tx) => {
        const created = await tx.platformSession.create({ data: next, select: SESSION_SELECT });
        const updated = await tx.platformSession.updateMany({
          where: { id: previousId, revokedAt: null },
          data: { revokedAt: now, revokedReason: 'rotated', replacedById: created.id },
        });
        if (updated.count !== 1) throw new RotationLost();
        return created;
      });
    } catch (error) {
      if (error instanceof RotationLost) return null;
      throw error;
    }
  }

  async revoke(sessionId: string, reason: string, now: Date): Promise<void> {
    await this.system.client.platformSession.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: now, revokedReason: reason },
    });
  }

  revokeChain(sessionId: string, reason: string, now: Date): Promise<number> {
    return this.system.client.$transaction(async (tx) => {
      let revoked = 0;
      let currentId: string | null = sessionId;
      // Follows replacedById forward to the newest session; bounded in case of corrupt data.
      for (let hops = 0; currentId && hops < 1000; hops++) {
        const session: { revokedAt: Date | null; replacedById: string | null } | null =
          await tx.platformSession.findUnique({
            where: { id: currentId },
            select: { revokedAt: true, replacedById: true },
          });
        if (!session) break;
        if (!session.revokedAt) {
          const result = await tx.platformSession.updateMany({
            where: { id: currentId, revokedAt: null },
            data: { revokedAt: now, revokedReason: reason },
          });
          revoked += result.count;
        }
        currentId = session.replacedById;
      }
      return revoked;
    });
  }

  async revokeOthers(userId: string, keepId: string, reason: string, now: Date): Promise<number> {
    const result = await this.system.client.platformSession.updateMany({
      where: { userId, revokedAt: null, id: { not: keepId } },
      data: { revokedAt: now, revokedReason: reason },
    });
    return result.count;
  }
}
