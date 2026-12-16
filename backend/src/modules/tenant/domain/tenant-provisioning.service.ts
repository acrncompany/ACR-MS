import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AppConfig } from '../../../core/config/app-config.js';
import { ConflictError, NotFoundError, ValidationError } from '../../../core/errors/app-error.js';
import { utcNow } from '../../../core/utils/clock.js';
import { NewInvite, TenantAdminRepository } from './tenant-admin.repository.js';
import type {
  InTransactionHook,
  InviteLink,
  IssuedInvite,
  ProvisionedTenant,
  ProvisionTenantInput,
  TenantSettingsInput,
} from './tenant-admin.types.js';
import { usernameProblems } from '../../user/domain/username.js';
import {
  EMPLOYEE_CODE_PREFIX_PATTERN,
  FIRM_CODE_PATTERN,
  INVITE_VALID_HOURS,
  TENANT_MODULES,
} from './tenant-defaults.js';

const HOUR_MS = 3_600_000;

/** SHA-256 of an invite token: the only form that is stored. */
export function hashInviteToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Problems with a Firm ID (already upper-cased), as readable sentences. Empty = valid
 * (availability not checked).
 */
export function firmCodeProblems(firmCode: string): string[] {
  return FIRM_CODE_PATTERN.test(firmCode)
    ? []
    : ['use 3 to 12 capital letters (A-Z) and digits (0-9), nothing else'];
}

function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/**
 * Creates tenants (the platform app's "create tenant") and their owner invites. A tenant gets, in
 * ONE transaction: the tenant row, tenant settings, the default roles and permissions, org
 * departments and positions, organisation types and Works, code counters and formats, its company
 * and first branch, the owner user (no password, top position and role) and a 72-hour invite.
 * Any error rolls everything back. The invite link is returned ONCE; only its hash is stored.
 */
@Injectable()
export class TenantProvisioningService {
  constructor(
    private readonly tenants: TenantAdminRepository,
    private readonly config: AppConfig,
  ) {}

  async provision(
    input: ProvisionTenantInput,
    platformUserId: string | null,
    audit: InTransactionHook<ProvisionedTenant>,
  ): Promise<{ tenant: ProvisionedTenant; invite: InviteLink }> {
    const problems = firmCodeProblems(input.firmCode);
    if (problems.length) {
      throw new ValidationError(`Firm ID: ${problems.join('; ')}.`, 'INVALID_FIRM_CODE');
    }
    // The owner has no linked employee, so any valid, non-code-like username.
    const usernameIssues = usernameProblems(input.owner.username, null);
    if (usernameIssues.length) {
      throw new ValidationError(
        `Owner username: ${usernameIssues.join('; ')}.`,
        'INVALID_USERNAME',
      );
    }
    await this.assertSettings(input, {
      countryCode: input.countryCode,
      currencyCode: input.currencyCode,
    });
    if (input.status === 'TRIAL' && !input.trialEndsAt) {
      throw new ValidationError('A trial tenant needs a trial end date', 'TRIAL_END_REQUIRED');
    }
    if (await this.tenants.firmCodeTaken(input.firmCode)) {
      throw new ConflictError('This Firm ID is already taken', 'FIRM_CODE_TAKEN');
    }

    const { invite, link } = this.newInvite(platformUserId);
    const tenant = await this.tenants.provision(input, invite, platformUserId, audit);
    return { tenant, invite: link };
  }

  /** Revokes the owner's open invites and returns a new link ONCE. */
  async reissueOwnerInvite(
    tenantId: string,
    platformUserId: string | null,
    audit: InTransactionHook<IssuedInvite>,
  ): Promise<{ issued: IssuedInvite; invite: InviteLink }> {
    const { invite, link } = this.newInvite(platformUserId);
    const issued = await this.tenants.reissueOwnerInvite(tenantId, invite, audit);
    if (!issued) throw new NotFoundError('Tenant not found');
    return { issued, invite: link };
  }

  /** Shared checks of the editable settings (create and update). */
  async assertSettings(
    input: TenantSettingsInput,
    refs: { countryCode?: string; currencyCode?: string } = {},
  ): Promise<void> {
    if (!EMPLOYEE_CODE_PREFIX_PATTERN.test(input.employeeCodePrefix)) {
      throw new ValidationError(
        'Employee code prefix: use 2 to 10 capital letters (A-Z) and digits (0-9)',
        'INVALID_CODE_PREFIX',
      );
    }
    if (!isTimeZone(input.timeZone)) {
      throw new ValidationError(`Unknown time zone "${input.timeZone}"`, 'UNKNOWN_TIME_ZONE');
    }
    const unknownModules = input.enabledModules.filter((m) => !TENANT_MODULES.includes(m));
    if (unknownModules.length) {
      throw new ValidationError(`Unknown modules: ${unknownModules.join(', ')}`, 'UNKNOWN_MODULE');
    }
    if (input.trialEndsAt && input.trialEndsAt <= utcNow()) {
      throw new ValidationError('The trial end date must be in the future', 'TRIAL_END_PAST');
    }
    const problems = await this.tenants.referenceProblems({ ...refs, planId: input.planId });
    if (problems.length) throw new ValidationError(problems.join('; '), 'UNKNOWN_REFERENCE');
  }

  private newInvite(createdBy: string | null): { invite: NewInvite; link: InviteLink } {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(utcNow().getTime() + INVITE_VALID_HOURS * HOUR_MS);
    // One app URL for every firm. The token travels in the URL FRAGMENT: browsers never send it
    // to a server or in a Referer. The accept page shows the Firm ID to sign in with.
    return {
      invite: { tokenHash: hashInviteToken(token), expiresAt, createdBy },
      link: { url: `${this.config.get('APP_URL')}/accept-invite#${token}`, expiresAt },
    };
  }
}
