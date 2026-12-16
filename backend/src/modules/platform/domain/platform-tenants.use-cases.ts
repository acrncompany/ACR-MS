import { Injectable } from '@nestjs/common';
import {
  ChangeTenantStatusUseCase,
  GetTenantDetailUseCase,
  ListTenantsUseCase,
  FirmCodeAvailabilityUseCase,
  type TenantStatusAction,
  UpdateTenantUseCase,
} from '../../tenant/domain/tenant-admin.use-cases.js';
import type {
  InviteLink,
  ProvisionTenantInput,
  TenantDetail,
  TenantListPage,
  TenantListQuery,
  TenantSettingsInput,
  TenantStatusChange,
} from '../../tenant/domain/tenant-admin.types.js';
import { DATE_FORMATS, TENANT_MODULES } from '../../tenant/domain/tenant-defaults.js';
import { TenantProvisioningService } from '../../tenant/domain/tenant-provisioning.service.js';
import {
  PlatformAuditRepository,
  PlatformAuditRow,
  PlatformClient,
  PlatformIdentity,
  PlatformReferenceData,
  PlatformReferenceRepository,
} from './platform.contracts.js';

/** Who did it and from where: every platform action writes platform_audit_logs. */
export interface PlatformActorContext {
  identity: PlatformIdentity;
  client: PlatformClient;
}

const actorFields = (ctx: PlatformActorContext) => ({
  actorId: ctx.identity.userId,
  ip: ctx.client.ip,
  userAgent: ctx.client.userAgent,
});

/** The create response: the invite link is in it ONCE. */
export interface CreatedTenant {
  tenantId: string;
  firmCode: string;
  ownerUserId: string;
  ownerUsername: string;
  invite: InviteLink;
}

/**
 * The platform's tenant administration. The tenant module owns every tenant write; these use cases
 * add the platform audit row INSIDE the same transaction (through the hook), so a change and its
 * audit row commit or roll back together.
 */
@Injectable()
export class PlatformTenantsUseCases {
  constructor(
    private readonly provisioning: TenantProvisioningService,
    private readonly listTenants: ListTenantsUseCase,
    private readonly getDetail: GetTenantDetailUseCase,
    private readonly firmCodes: FirmCodeAvailabilityUseCase,
    private readonly updateTenant: UpdateTenantUseCase,
    private readonly changeStatus: ChangeTenantStatusUseCase,
    private readonly audit: PlatformAuditRepository,
    private readonly reference: PlatformReferenceRepository,
  ) {}

  list(query: TenantListQuery): Promise<TenantListPage> {
    return this.listTenants.execute(query);
  }

  detail(tenantId: string): Promise<TenantDetail> {
    return this.getDetail.execute(tenantId);
  }

  firmCodeAvailability(firmCode: string): Promise<{ available: boolean; problems: string[] }> {
    return this.firmCodes.execute(firmCode);
  }

  async referenceData(): Promise<PlatformReferenceData> {
    return {
      ...(await this.reference.load()),
      modules: TENANT_MODULES,
      dateFormats: DATE_FORMATS,
      timeZones: Intl.supportedValuesOf('timeZone'),
    };
  }

  /** Creates the tenant; the invite link is in the result ONCE (never stored, never audited). */
  async create(input: ProvisionTenantInput, ctx: PlatformActorContext): Promise<CreatedTenant> {
    const { tenant, invite } = await this.provisioning.provision(
      input,
      ctx.identity.userId,
      (tx, created) =>
        this.audit.recordIn(tx, {
          ...actorFields(ctx),
          action: 'platform.tenant.create',
          targetType: 'tenant',
          targetId: created.tenantId,
          tenantId: created.tenantId,
          after: {
            firmCode: created.firmCode,
            employeeCodePrefix: input.employeeCodePrefix,
            name: input.name,
            legalName: input.legalName,
            status: input.status,
            planId: input.planId,
            ownerUserId: created.ownerUserId,
            ownerUsername: created.ownerUsername,
            ownerEmail: input.owner.email,
            branchId: created.branchId,
            inviteId: created.inviteId,
          },
        }),
    );
    return {
      tenantId: tenant.tenantId,
      firmCode: tenant.firmCode,
      ownerUserId: tenant.ownerUserId,
      ownerUsername: tenant.ownerUsername,
      invite,
    };
  }

  async update(
    tenantId: string,
    version: number,
    input: TenantSettingsInput,
    ctx: PlatformActorContext,
  ): Promise<TenantDetail> {
    await this.updateTenant.execute(tenantId, version, input, (tx, change) =>
      this.audit.recordIn(tx, {
        ...actorFields(ctx),
        action: 'platform.tenant.update',
        targetType: 'tenant',
        targetId: tenantId,
        tenantId,
        before: change.before,
        after: change.after,
      }),
    );
    return this.detail(tenantId);
  }

  async setStatus(
    tenantId: string,
    action: TenantStatusAction,
    reason: string,
    ctx: PlatformActorContext,
  ): Promise<TenantStatusChange> {
    return this.changeStatus.execute(tenantId, action, reason, (tx, change) =>
      this.audit.recordIn(tx, {
        ...actorFields(ctx),
        action: `platform.tenant.${action}`,
        targetType: 'tenant',
        targetId: tenantId,
        tenantId,
        reason: reason.trim(),
        before: { status: change.from },
        after: { status: change.to, revokedSessions: change.revokedSessions },
      }),
    );
  }

  /** Revokes the owner's open invites and returns a new link ONCE. */
  async resendInvite(tenantId: string, ctx: PlatformActorContext): Promise<InviteLink> {
    const { invite } = await this.provisioning.reissueOwnerInvite(
      tenantId,
      ctx.identity.userId,
      (tx, issued) =>
        this.audit.recordIn(tx, {
          ...actorFields(ctx),
          action: 'platform.tenant.invite.resend',
          targetType: 'user',
          targetId: issued.userId,
          tenantId,
          after: {
            inviteId: issued.inviteId,
            email: issued.email,
            revokedInvites: issued.revokedInvites,
          },
        }),
    );
    return invite;
  }

  async auditLog(
    tenantId: string,
    page: number,
    pageSize: number,
  ): Promise<{ rows: PlatformAuditRow[]; total: number; page: number; pageSize: number }> {
    await this.getDetail.execute(tenantId); // 404 for an unknown tenant
    return { ...(await this.audit.listForTenant(tenantId, page, pageSize)), page, pageSize };
  }
}
