import { Module } from '@nestjs/common';
import { CryptoRefreshTokens } from '../auth/data/crypto-refresh-tokens.js';
import { ScryptPasswordHasher } from '../auth/data/scrypt-password-hasher.js';
import { PasswordHasher } from '../auth/domain/password-hasher.js';
import { RefreshTokens } from '../auth/domain/refresh-tokens.js';
import { CsrfGuard } from '../auth/presentation/guards.js';
import { TenantModule } from '../tenant/tenant.module.js';
import { JwtPlatformTokenIssuer } from './data/jwt-platform-token-issuer.js';
import { PrismaPlatformAuditRepository } from './data/prisma-platform-audit.repository.js';
import { PrismaPlatformReferenceRepository } from './data/prisma-platform-reference.repository.js';
import { PrismaPlatformSessionRepository } from './data/prisma-platform-session.repository.js';
import { PrismaPlatformUserRepository } from './data/prisma-platform-user.repository.js';
import {
  CreatePlatformAdminUseCase,
  PlatformAuthenticateUseCase,
  PlatformChangePasswordUseCase,
  PlatformLoginUseCase,
  PlatformLogoutUseCase,
  PlatformMeUseCase,
  PlatformRefreshUseCase,
} from './domain/platform-auth.use-cases.js';
import { PlatformAuditUseCases } from './domain/platform-audit.use-cases.js';
import { PlatformTenantsUseCases } from './domain/platform-tenants.use-cases.js';
import {
  PlatformAuditRepository,
  PlatformReferenceRepository,
  PlatformSessionRepository,
  PlatformTokenIssuer,
  PlatformUserRepository,
} from './domain/platform.contracts.js';
import { PlatformAuditController } from './presentation/platform-audit.controller.js';
import { PlatformAuthController } from './presentation/platform-auth.controller.js';
import {
  PlatformAuthGuard,
  PlatformHostGuard,
  PlatformPasswordChangeGuard,
} from './presentation/platform-guards.js';
import { PlatformTenantsController } from './presentation/platform-tenants.controller.js';

/** Storage and crypto of the platform users; shared with the bootstrap CLI module. */
export const PLATFORM_USER_PROVIDERS = [
  { provide: PlatformUserRepository, useClass: PrismaPlatformUserRepository },
  { provide: PasswordHasher, useClass: ScryptPasswordHasher },
  CreatePlatformAdminUseCase,
];

/**
 * The platform (super admin) API under /platform-api/v1, fully separate from the tenant API: own
 * host, JWT secret and audience, refresh cookie, sessions, users and audit log.
 */
@Module({
  imports: [TenantModule],
  controllers: [PlatformAuthController, PlatformTenantsController, PlatformAuditController],
  providers: [
    ...PLATFORM_USER_PROVIDERS,
    { provide: PlatformSessionRepository, useClass: PrismaPlatformSessionRepository },
    { provide: PlatformAuditRepository, useClass: PrismaPlatformAuditRepository },
    { provide: PlatformReferenceRepository, useClass: PrismaPlatformReferenceRepository },
    { provide: PlatformTokenIssuer, useClass: JwtPlatformTokenIssuer },
    { provide: RefreshTokens, useClass: CryptoRefreshTokens },
    PlatformAuditUseCases,
    PlatformLoginUseCase,
    PlatformRefreshUseCase,
    PlatformLogoutUseCase,
    PlatformChangePasswordUseCase,
    PlatformMeUseCase,
    PlatformAuthenticateUseCase,
    PlatformTenantsUseCases,
    PlatformHostGuard,
    PlatformAuthGuard,
    PlatformPasswordChangeGuard,
    CsrfGuard,
  ],
})
export class PlatformModule {}
