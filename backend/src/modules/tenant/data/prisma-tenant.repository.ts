import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../core/database/prisma.service.js';
import { SystemPrismaService } from '../../../core/database/system-prisma.service.js';
import { TenantContext } from '../../../core/tenant/tenant-context.js';
import {
  SessionPolicy,
  SessionTenant,
  SignInTenant,
  TenantProfile,
} from '../domain/tenant.entity.js';
import { canSignIn } from '../domain/tenant-status.js';
import { TenantRepository } from '../domain/tenant.repository.js';
import { utcNow } from '../../../core/utils/clock.js';

interface TenantLookupRow {
  id: string;
  name: string;
  firmCode: string;
  status: string;
  trialEndsAt: Date | null;
}

/**
 * The tenant has to be found before one is known, and RLS hides every tenants row from
 * acrms_app until app.tenant_id is set. So the lookups before a tenant context exists go through
 * SECURITY DEFINER functions that return only what is needed: resolve_tenant_by_firm_code (sign-in
 * by Firm ID) and session_tenant_by_refresh_hash (refresh / logout cookie, tenant id only).
 */
@Injectable()
export class PrismaTenantRepository extends TenantRepository {
  constructor(
    private readonly system: SystemPrismaService,
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
  ) {
    super();
  }

  async findCurrentProfile(): Promise<TenantProfile | null> {
    // `tenants` is not auto-scoped; RLS (app.tenant_id) limits it to the current tenant's row.
    const tenant = await this.prisma.client.tenant.findFirst({
      where: { deletedAt: null },
      select: {
        id: true,
        name: true,
        firmCode: true,
        status: true,
        settings: { select: { branding: true, defaultLocale: true } },
      },
    });
    if (!tenant) return null;
    const branding = tenant.settings?.branding;
    return {
      id: tenant.id,
      name: tenant.name,
      firmCode: tenant.firmCode,
      status: tenant.status,
      branding:
        branding && typeof branding === 'object' && !Array.isArray(branding) ? branding : {},
      defaultLocale: tenant.settings?.defaultLocale ?? 'en',
    };
  }

  async findCurrentSessionPolicy(): Promise<SessionPolicy> {
    const settings = await this.prisma.client.tenantSettings.findFirst({
      where: { deletedAt: null },
      select: { refreshTokenDays: true, sessionMaxDays: true, idleTimeoutMinutes: true },
    });
    return settings ?? { refreshTokenDays: 7, sessionMaxDays: 30, idleTimeoutMinutes: null };
  }

  async findByFirmCode(firmCode: string): Promise<SignInTenant | null> {
    const rows = await this.system.client.$queryRaw<TenantLookupRow[]>`
      SELECT id, name, "firmCode", status::text AS status, "trialEndsAt"
      FROM resolve_tenant_by_firm_code(${firmCode})`;
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      firmCode: row.firmCode,
      canSignIn: canSignIn(row.status, row.trialEndsAt, utcNow()),
    };
  }

  async findBySessionTokenHash(hash: string): Promise<SessionTenant | null> {
    const rows = await this.system.client.$queryRaw<{ tenantId: string | null }[]>`
      SELECT session_tenant_by_refresh_hash(${hash})::text AS "tenantId"`;
    const tenantId = rows[0]?.tenantId;
    if (!tenantId) return null;
    // Awaited INSIDE run(): a Prisma query only executes when awaited, so returning the bare
    // query would run it after the tenant context ended.
    const tenant = await this.tenantContext.run(
      tenantId,
      async () =>
        await this.prisma.client.tenant.findFirst({
          where: { deletedAt: null },
          select: { status: true, trialEndsAt: true },
        }),
    );
    return {
      tenantId,
      canSignIn: !!tenant && canSignIn(tenant.status, tenant.trialEndsAt, utcNow()),
    };
  }
}
