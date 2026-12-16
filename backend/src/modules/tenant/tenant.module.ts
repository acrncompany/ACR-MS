import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { PrismaTenantAdminRepository } from './data/prisma-tenant-admin.repository.js';
import { PrismaTenantRepository } from './data/prisma-tenant.repository.js';
import { GetSessionPolicyUseCase, GetTenantProfileUseCase } from './domain/get-tenant.use-cases.js';
import {
  FindSessionTenantUseCase,
  FindSignInTenantUseCase,
} from './domain/resolve-tenant.use-cases.js';
import { TenantAdminRepository } from './domain/tenant-admin.repository.js';
import {
  ChangeTenantStatusUseCase,
  GetTenantDetailUseCase,
  InspectInviteUseCase,
  ListTenantsUseCase,
  TenantLabelsUseCase,
  RedeemInviteUseCase,
  FirmCodeAvailabilityUseCase,
  UpdateTenantUseCase,
} from './domain/tenant-admin.use-cases.js';
import { TenantProvisioningService } from './domain/tenant-provisioning.service.js';
import { TenantRepository } from './domain/tenant.repository.js';

const ADMIN_USE_CASES = [
  TenantProvisioningService,
  ListTenantsUseCase,
  TenantLabelsUseCase,
  GetTenantDetailUseCase,
  FirmCodeAvailabilityUseCase,
  UpdateTenantUseCase,
  ChangeTenantStatusUseCase,
  InspectInviteUseCase,
  RedeemInviteUseCase,
];

@Module({
  imports: [AuditModule],
  providers: [
    { provide: TenantRepository, useClass: PrismaTenantRepository },
    { provide: TenantAdminRepository, useClass: PrismaTenantAdminRepository },
    FindSignInTenantUseCase,
    FindSessionTenantUseCase,
    GetTenantProfileUseCase,
    GetSessionPolicyUseCase,
    ...ADMIN_USE_CASES,
  ],
  exports: [
    FindSignInTenantUseCase,
    FindSessionTenantUseCase,
    GetTenantProfileUseCase,
    GetSessionPolicyUseCase,
    ...ADMIN_USE_CASES,
  ],
})
export class TenantModule {}
