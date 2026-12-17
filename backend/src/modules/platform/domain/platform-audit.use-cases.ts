import { Injectable } from '@nestjs/common';
import { TenantLabelsUseCase } from '../../tenant/domain/tenant-admin.use-cases.js';
import type { TenantLabel } from '../../tenant/domain/tenant-admin.types.js';
import {
  PlatformAuditQuery,
  PlatformAuditRepository,
  PlatformAuditRow,
} from './platform.contracts.js';

/** One row of the platform-wide audit list, with the tenant it concerns (if any). */
export interface PlatformAuditEntryView extends PlatformAuditRow {
  tenant: TenantLabel | null;
}

export interface PlatformAuditPage {
  rows: PlatformAuditEntryView[];
  total: number;
  page: number;
  pageSize: number;
}

export interface PlatformAuditFilters {
  actions: string[];
  admins: { id: string; name: string; username: string; email: string | null; isActive: boolean }[];
}

/**
 * The platform-wide audit list (every platform action, newest first): paged, filtered by tenant,
 * platform admin and action. Read-only: platform_audit_logs is append-only.
 */
@Injectable()
export class PlatformAuditUseCases {
  constructor(
    private readonly audit: PlatformAuditRepository,
    private readonly tenantLabels: TenantLabelsUseCase,
  ) {}

  async list(query: PlatformAuditQuery): Promise<PlatformAuditPage> {
    const { rows, total } = await this.audit.list(query);
    const ids = rows.map((r) => r.tenantId).filter((id): id is string => id !== null);
    const labels = new Map((await this.tenantLabels.execute(ids)).map((t) => [t.id, t]));
    return {
      rows: rows.map(({ tenantId, ...row }) => ({
        ...row,
        tenant: tenantId
          ? (labels.get(tenantId) ?? { id: tenantId, name: '', firmCode: '' })
          : null,
      })),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async filters(): Promise<PlatformAuditFilters> {
    const [actions, admins] = await Promise.all([this.audit.actions(), this.audit.actors()]);
    return { actions, admins };
  }
}
