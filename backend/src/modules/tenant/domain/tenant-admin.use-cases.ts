import { Injectable } from '@nestjs/common';
import { ConflictError, NotFoundError, ValidationError } from '../../../core/errors/app-error.js';
import { utcNow } from '../../../core/utils/clock.js';
import { TenantAdminRepository } from './tenant-admin.repository.js';
import type {
  InTransactionHook,
  InviteSummary,
  TenantChange,
  TenantDetail,
  TenantLabel,
  TenantListPage,
  TenantListQuery,
  TenantSettingsInput,
  TenantStatusChange,
} from './tenant-admin.types.js';
import {
  hashInviteToken,
  firmCodeProblems,
  TenantProvisioningService,
} from './tenant-provisioning.service.js';
import { normalizeFirmCode } from './tenant-defaults.js';
import type { TenantStatus } from './tenant-status.js';

@Injectable()
export class ListTenantsUseCase {
  constructor(private readonly tenants: TenantAdminRepository) {}

  execute(query: TenantListQuery): Promise<TenantListPage> {
    return this.tenants.list(query);
  }
}

/** Name and Firm ID of the given tenants (e.g. for the platform audit log). */
@Injectable()
export class TenantLabelsUseCase {
  constructor(private readonly tenants: TenantAdminRepository) {}

  execute(ids: string[]): Promise<TenantLabel[]> {
    return this.tenants.labels([...new Set(ids)]);
  }
}

@Injectable()
export class GetTenantDetailUseCase {
  constructor(private readonly tenants: TenantAdminRepository) {}

  async execute(tenantId: string): Promise<TenantDetail> {
    const detail = await this.tenants.detail(tenantId);
    if (!detail) throw new NotFoundError('Tenant not found');
    return detail;
  }
}

@Injectable()
export class FirmCodeAvailabilityUseCase {
  constructor(private readonly tenants: TenantAdminRepository) {}

  async execute(firmCode: string): Promise<{ available: boolean; problems: string[] }> {
    const code = normalizeFirmCode(firmCode);
    const problems = firmCodeProblems(code);
    if (problems.length) return { available: false, problems };
    const taken = await this.tenants.firmCodeTaken(code);
    return { available: !taken, problems: taken ? ['this Firm ID is already taken'] : [] };
  }
}

@Injectable()
export class UpdateTenantUseCase {
  constructor(
    private readonly tenants: TenantAdminRepository,
    private readonly provisioning: TenantProvisioningService,
  ) {}

  async execute(
    tenantId: string,
    expectedVersion: number,
    input: TenantSettingsInput,
    audit: InTransactionHook<TenantChange>,
  ): Promise<TenantChange> {
    await this.provisioning.assertSettings(input);
    const change = await this.tenants.update(tenantId, expectedVersion, input, audit);
    if (!change) throw new NotFoundError('Tenant not found');
    return change;
  }
}

/** Which statuses each platform action may start from. */
const STATUS_ACTIONS = {
  suspend: { to: 'SUSPENDED', from: ['TRIAL', 'ACTIVE'] },
  cancel: { to: 'CANCELLED', from: ['TRIAL', 'ACTIVE', 'SUSPENDED'] },
  reactivate: { to: 'ACTIVE', from: ['SUSPENDED', 'CANCELLED'] },
} as const satisfies Record<string, { to: TenantStatus; from: readonly TenantStatus[] }>;

export type TenantStatusAction = keyof typeof STATUS_ACTIONS;

/**
 * Suspend, cancel or reactivate a tenant (a reason is required). Suspending or cancelling blocks
 * sign-in at once and revokes all of the tenant's sessions in the same transaction; data is kept.
 */
@Injectable()
export class ChangeTenantStatusUseCase {
  constructor(private readonly tenants: TenantAdminRepository) {}

  async execute(
    tenantId: string,
    action: TenantStatusAction,
    reason: string,
    audit: InTransactionHook<TenantStatusChange>,
  ): Promise<TenantStatusChange> {
    const trimmed = reason.trim();
    if (!trimmed) throw new ValidationError('A reason is required', 'REASON_REQUIRED');
    const { to, from } = STATUS_ACTIONS[action];
    const change = await this.tenants.setStatus(tenantId, to, from, trimmed, audit);
    if (!change) throw new NotFoundError('Tenant not found');
    return change;
  }
}

const INVALID_INVITE = 'This invite link is invalid or has expired.';

/** Tenant side (public page): who the invite is for. The tenant comes from the token. */
@Injectable()
export class InspectInviteUseCase {
  constructor(private readonly tenants: TenantAdminRepository) {}

  async execute(token: string): Promise<InviteSummary> {
    const invite = await this.tenants.findOpenInvite(hashInviteToken(token), utcNow());
    if (!invite) throw new NotFoundError(INVALID_INVITE);
    return invite;
  }
}

/**
 * Tenant side: uses the invite ONCE and sets the owner's password (already checked against the
 * policy and hashed by the caller). The tenant comes from the invite token itself.
 */
@Injectable()
export class RedeemInviteUseCase {
  constructor(private readonly tenants: TenantAdminRepository) {}

  async execute(token: string, passwordHash: string, ip: string | null): Promise<void> {
    const ok = await this.tenants.redeemInvite(hashInviteToken(token), passwordHash, utcNow(), ip);
    if (!ok) throw new ConflictError(INVALID_INVITE, 'INVITE_INVALID');
  }
}
