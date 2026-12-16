import { Controller, Get, Query, VERSION_NEUTRAL } from '@nestjs/common';
import { PLATFORM_API_BASE } from '../../../core/http/platform-route.js';
import { ZodValidationPipe } from '../../../core/validation/zod-validation.pipe.js';
import {
  type PlatformAuditFilters,
  type PlatformAuditPage,
  PlatformAuditUseCases,
} from '../domain/platform-audit.use-cases.js';
import { PlatformRoute } from './platform-http.js';
import { auditQuerySchema, type AuditQueryDto } from './platform.dto.js';

/** The platform-wide audit log (every platform action). Read-only. */
@PlatformRoute()
@Controller({ path: `${PLATFORM_API_BASE}/audit`, version: VERSION_NEUTRAL })
export class PlatformAuditController {
  constructor(private readonly audit: PlatformAuditUseCases) {}

  @Get()
  list(
    @Query(new ZodValidationPipe(auditQuerySchema)) query: AuditQueryDto,
  ): Promise<PlatformAuditPage> {
    return this.audit.list(query);
  }

  /** Options of the action and admin filters. */
  @Get('filters')
  filters(): Promise<PlatformAuditFilters> {
    return this.audit.filters();
  }
}
