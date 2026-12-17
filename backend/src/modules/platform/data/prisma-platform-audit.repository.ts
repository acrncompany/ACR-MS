import { isIP } from 'node:net';
import { Injectable } from '@nestjs/common';
import type { TenantTransaction } from '../../../core/database/prisma.service.js';
import { SystemPrismaService } from '../../../core/database/system-prisma.service.js';
import {
  PlatformAuditEntry,
  PlatformAuditListRow,
  PlatformAuditQuery,
  PlatformAuditRepository,
  PlatformAuditRow,
} from '../domain/platform.contracts.js';

const ROW_SELECT = {
  id: true,
  createdAt: true,
  action: true,
  targetType: true,
  targetId: true,
  reason: true,
  ip: true,
  before: true,
  after: true,
  actor: { select: { id: true, name: true, username: true, email: true } },
} as const;

type AuditData = Parameters<SystemPrismaService['client']['platformAuditLog']['create']>[0]['data'];

/** Row data for platform_audit_logs. The column is INET: anything that is not an IP is dropped. */
export function auditData(entry: PlatformAuditEntry): AuditData {
  return {
    actorId: entry.actorId,
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId ?? null,
    tenantId: entry.tenantId ?? null,
    reason: entry.reason ?? null,
    ip: entry.ip && isIP(entry.ip) ? entry.ip : null,
    userAgent: entry.userAgent?.slice(0, 512) ?? null,
    before: (entry.before ?? undefined) as AuditData['before'],
    after: (entry.after ?? undefined) as AuditData['after'],
  };
}

/** platform_audit_logs: append-only (trigger + INSERT/SELECT grant only). */
@Injectable()
export class PrismaPlatformAuditRepository extends PlatformAuditRepository {
  constructor(private readonly system: SystemPrismaService) {
    super();
  }

  async record(entry: PlatformAuditEntry): Promise<void> {
    await this.system.client.platformAuditLog.create({ data: auditData(entry) });
  }

  async recordIn(tx: TenantTransaction, entry: PlatformAuditEntry): Promise<void> {
    await tx.platformAuditLog.create({ data: auditData(entry) });
  }

  async listForTenant(
    tenantId: string,
    page: number,
    pageSize: number,
  ): Promise<{ rows: PlatformAuditRow[]; total: number }> {
    const db = this.system.client;
    const [rows, total] = await Promise.all([
      db.platformAuditLog.findMany({
        where: { tenantId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: ROW_SELECT,
      }),
      db.platformAuditLog.count({ where: { tenantId } }),
    ]);
    return {
      rows: rows.map(({ createdAt, ...row }) => ({ ...row, at: createdAt })),
      total,
    };
  }

  async list(query: PlatformAuditQuery): Promise<{ rows: PlatformAuditListRow[]; total: number }> {
    const db = this.system.client;
    const where = {
      ...(query.tenantId ? { tenantId: query.tenantId } : {}),
      ...(query.actorId ? { actorId: query.actorId } : {}),
      ...(query.action ? { action: query.action } : {}),
    };
    const [rows, total] = await Promise.all([
      db.platformAuditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        // tenantId only: the tenant relation is under RLS (the caller resolves labels).
        select: { ...ROW_SELECT, tenantId: true },
      }),
      db.platformAuditLog.count({ where }),
    ]);
    return {
      rows: rows.map(({ createdAt, ...row }) => ({ ...row, at: createdAt })),
      total,
    };
  }

  async actions(): Promise<string[]> {
    const rows = await this.system.client.platformAuditLog.findMany({
      distinct: ['action'],
      select: { action: true },
      orderBy: { action: 'asc' },
    });
    return rows.map((r) => r.action);
  }

  async actors(): Promise<
    { id: string; name: string; username: string; email: string | null; isActive: boolean }[]
  > {
    return this.system.client.platformUser.findMany({
      select: { id: true, name: true, username: true, email: true, isActive: true },
      orderBy: { name: 'asc' },
    });
  }
}
