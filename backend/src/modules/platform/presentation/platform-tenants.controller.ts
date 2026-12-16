import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  VERSION_NEUTRAL,
} from '@nestjs/common';
import { z } from 'zod';
import { PLATFORM_API_BASE } from '../../../core/http/platform-route.js';
import { ZodValidationPipe } from '../../../core/validation/zod-validation.pipe.js';
import type {
  InviteLink,
  TenantDetail,
  TenantListPage,
  TenantStatusChange,
} from '../../tenant/domain/tenant-admin.types.js';
import type { TenantStatusAction } from '../../tenant/domain/tenant-admin.use-cases.js';
import {
  type CreatedTenant,
  type PlatformActorContext,
  PlatformTenantsUseCases,
} from '../domain/platform-tenants.use-cases.js';
import type { PlatformAuditRow, PlatformReferenceData } from '../domain/platform.contracts.js';
import { PlatformActor, PlatformRoute } from './platform-http.js';
import {
  createTenantSchema,
  listTenantsQuerySchema,
  pageQuerySchema,
  reasonSchema,
  firmCodeQuerySchema,
  updateTenantSchema,
  type CreateTenantDto,
  type ListTenantsQueryDto,
  type ReasonDto,
  type UpdateTenantDto,
} from './platform.dto.js';

const idParam = new ZodValidationPipe(z.uuid());
const statusAction = new ZodValidationPipe(z.enum(['suspend', 'reactivate', 'cancel']));

/** Tenant administration. Every platform user is a super admin; every action is audited. */
@PlatformRoute()
@Controller({ path: PLATFORM_API_BASE, version: VERSION_NEUTRAL })
export class PlatformTenantsController {
  constructor(private readonly tenants: PlatformTenantsUseCases) {}

  @Get('reference-data')
  referenceData(): Promise<PlatformReferenceData> {
    return this.tenants.referenceData();
  }

  @Get('tenants')
  list(
    @Query(new ZodValidationPipe(listTenantsQuerySchema)) query: ListTenantsQueryDto,
  ): Promise<TenantListPage> {
    return this.tenants.list(query);
  }

  @Get('tenants/firm-code-available')
  firmCodeAvailable(
    @Query(new ZodValidationPipe(firmCodeQuerySchema)) query: { firmCode: string },
  ): Promise<{ available: boolean; problems: string[] }> {
    return this.tenants.firmCodeAvailability(query.firmCode);
  }

  /** The invite link is in this response ONCE; it is never stored or shown again. */
  @Post('tenants')
  @HttpCode(201)
  create(
    @Body(new ZodValidationPipe(createTenantSchema)) body: CreateTenantDto,
    @PlatformActor() actor: PlatformActorContext,
  ): Promise<CreatedTenant> {
    return this.tenants.create(body, actor);
  }

  @Get('tenants/:id')
  detail(@Param('id', idParam) id: string): Promise<TenantDetail> {
    return this.tenants.detail(id);
  }

  @Put('tenants/:id/settings')
  update(
    @Param('id', idParam) id: string,
    @Body(new ZodValidationPipe(updateTenantSchema)) body: UpdateTenantDto,
    @PlatformActor() actor: PlatformActorContext,
  ): Promise<TenantDetail> {
    const { version, ...settings } = body;
    return this.tenants.update(id, version, settings, actor);
  }

  /** Revokes the owner's open invites; the new link is in this response ONCE. */
  @Post('tenants/:id/invite')
  @HttpCode(201)
  resendInvite(
    @Param('id', idParam) id: string,
    @PlatformActor() actor: PlatformActorContext,
  ): Promise<{ invite: InviteLink }> {
    return this.tenants.resendInvite(id, actor).then((invite) => ({ invite }));
  }

  /** suspend | reactivate | cancel, with a required reason. Declared after the fixed paths. */
  @Post('tenants/:id/:action')
  @HttpCode(200)
  setStatus(
    @Param('id', idParam) id: string,
    @Param('action', statusAction) action: TenantStatusAction,
    @Body(new ZodValidationPipe(reasonSchema)) body: ReasonDto,
    @PlatformActor() actor: PlatformActorContext,
  ): Promise<TenantStatusChange> {
    return this.tenants.setStatus(id, action, body.reason, actor);
  }

  @Get('tenants/:id/audit')
  audit(
    @Param('id', idParam) id: string,
    @Query(new ZodValidationPipe(pageQuerySchema)) query: { page: number; pageSize: number },
  ): Promise<{ rows: PlatformAuditRow[]; total: number; page: number; pageSize: number }> {
    return this.tenants.auditLog(id, query.page, query.pageSize);
  }
}
