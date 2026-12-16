import { Injectable } from '@nestjs/common';
import { CODE_KINDS, issueCode } from '../../../core/codes/code-sequence.js';
import { mapIntegrityError } from '../../../core/database/db-errors.js';
import { PrismaService, type TenantTransaction } from '../../../core/database/prisma.service.js';
import { SystemPrismaService } from '../../../core/database/system-prisma.service.js';
import { ConflictError, ValidationError } from '../../../core/errors/app-error.js';
import { TenantContext } from '../../../core/tenant/tenant-context.js';
import { utcNow } from '../../../core/utils/clock.js';
import { RecordAuditUseCase } from '../../audit/domain/record-audit.use-case.js';
import { NewInvite, TenantAdminRepository } from '../domain/tenant-admin.repository.js';
import type {
  InTransactionHook,
  InviteSummary,
  IssuedInvite,
  ProvisionedTenant,
  ProvisionTenantInput,
  TenantChange,
  TenantDetail,
  TenantListPage,
  TenantListQuery,
  TenantPasswordRules,
  TenantSettingsInput,
  TenantStatusChange,
  TenantLabel,
} from '../domain/tenant-admin.types.js';
import {
  COMPLIANCE_LAWS,
  DEPARTMENTS,
  ORGANISATION_TYPES,
  OWNER_POSITION_CODE,
  OWNER_ROLE_KEY,
  POSITIONS,
  ROLES,
} from '../domain/tenant-defaults.js';
import { canSignIn, type TenantStatus } from '../domain/tenant-status.js';

/** Long enough for a full provisioning (roles, permissions, org chart, lookups). */
const PROVISION_TIMEOUT_MS = 30_000;
const CODE_DIGITS = 4;

interface ListRow {
  id: string;
  name: string;
  legalName: string;
  firmCode: string;
  status: TenantStatus;
  planId: string | null;
  planCode: string | null;
  planName: string | null;
  createdAt: Date;
  userCount: bigint;
  totalCount: bigint;
}

/** The tenants columns behind the editable settings. */
function tenantColumns(input: TenantSettingsInput) {
  return {
    name: input.name,
    legalName: input.legalName,
    employeeCodePrefix: input.employeeCodePrefix,
    timeZone: input.timeZone,
    dateFormat: input.dateFormat,
    fyStartMonth: input.fyStartMonth,
    addressLine1: input.addressLine1,
    addressLine2: input.addressLine2,
    city: input.city,
    state: input.state,
    postalCode: input.postalCode,
    pan: input.pan,
    gstin: input.gstin,
    planId: input.planId,
    trialEndsAt: input.trialEndsAt,
    billingName: input.billingName,
    billingEmail: input.billingEmail,
    billingPhone: input.billingPhone,
    maxUsers: input.maxUsers,
    maxBranches: input.maxBranches,
    maxStorageMb: input.maxStorageMb,
    enabledModules: input.enabledModules,
    passwordRules: { ...input.passwordRules } as Record<string, number>,
    primaryColor: input.primaryColor,
  };
}

const TENANT_SELECT = {
  id: true,
  version: true,
  name: true,
  legalName: true,
  firmCode: true,
  employeeCodePrefix: true,
  status: true,
  countryCode: true,
  currencyCode: true,
  timeZone: true,
  dateFormat: true,
  fyStartMonth: true,
  addressLine1: true,
  addressLine2: true,
  city: true,
  state: true,
  postalCode: true,
  pan: true,
  gstin: true,
  planId: true,
  trialEndsAt: true,
  billingName: true,
  billingEmail: true,
  billingPhone: true,
  maxUsers: true,
  maxBranches: true,
  maxStorageMb: true,
  enabledModules: true,
  passwordRules: true,
  primaryColor: true,
  createdAt: true,
  updatedAt: true,
  plan: { select: { id: true, code: true, name: true } },
  settings: { select: { idleTimeoutMinutes: true, defaultLocale: true } },
} as const;

const staleTenant = () =>
  new ConflictError(
    'Someone else changed this tenant. Reload it and make your change again.',
    'STALE_TENANT',
  );

const findTenant = (tx: TenantTransaction, tenantId: string) =>
  tx.tenant.findFirst({ where: { id: tenantId, deletedAt: null }, select: TENANT_SELECT });
type TenantRow = NonNullable<Awaited<ReturnType<typeof findTenant>>>;

function settingsOf(row: TenantRow): TenantSettingsInput {
  return {
    name: row.name,
    legalName: row.legalName,
    employeeCodePrefix: row.employeeCodePrefix,
    timeZone: row.timeZone,
    dateFormat: row.dateFormat,
    fyStartMonth: row.fyStartMonth,
    addressLine1: row.addressLine1,
    addressLine2: row.addressLine2,
    city: row.city,
    state: row.state,
    postalCode: row.postalCode,
    pan: row.pan,
    gstin: row.gstin,
    planId: row.planId,
    trialEndsAt: row.trialEndsAt,
    billingName: row.billingName,
    billingEmail: row.billingEmail,
    billingPhone: row.billingPhone,
    maxUsers: row.maxUsers,
    maxBranches: row.maxBranches,
    maxStorageMb: row.maxStorageMb,
    enabledModules: row.enabledModules,
    passwordRules: (row.passwordRules ?? {}) as TenantPasswordRules,
    primaryColor: row.primaryColor,
    idleTimeoutMinutes: row.settings?.idleTimeoutMinutes ?? null,
    defaultLocale: row.settings?.defaultLocale ?? 'en',
  };
}

/** JSON-safe snapshot of the settings for audit rows (dates as ISO strings). */
function snapshot(settings: TenantSettingsInput): Record<string, unknown> {
  return { ...settings, trialEndsAt: settings.trialEndsAt?.toISOString() ?? null };
}

/**
 * True once the tenant issued a people code (employees and articles share the series): the
 * employee code prefix is then fixed, so issued codes and new ones keep one format. The counter
 * never goes back, so a deleted mistaken row still counts.
 */
async function peopleCodeIssued(tx: TenantTransaction): Promise<boolean> {
  const [counter, employees, articles] = await Promise.all([
    tx.codeSequence.findFirst({ where: { kind: 'hrPerson' }, select: { lastValue: true } }),
    tx.employee.count(),
    tx.article.count(),
  ]);
  return (counter?.lastValue ?? 0) > 0 || employees > 0 || articles > 0;
}

const OPEN_INVITE = (tokenHash: string, now: Date) =>
  ({
    tokenHash,
    usedAt: null,
    revokedAt: null,
    expiresAt: { gt: now },
    user: { status: 'ACTIVE', deletedAt: null, passwordHash: null },
  }) as const;

/**
 * Tenant administration for the platform app. Every write on ONE tenant runs in that tenant's
 * context, so row-level security checks it exactly like the tenant's own requests. Documented
 * exception to "no cross-module DB access": provisioning (and the status change / invite flow it
 * starts) writes the bootstrap rows of other modules (roles, org chart, branch, owner user,
 * sessions), because they must be created atomically in ONE transaction.
 */
@Injectable()
export class PrismaTenantAdminRepository extends TenantAdminRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly system: SystemPrismaService,
    private readonly tenantContext: TenantContext,
    private readonly audit: RecordAuditUseCase,
  ) {
    super();
  }

  /** Runs `fn` in one transaction in the context of `tenantId` (app.tenant_id set). */
  private inTenant<T>(
    tenantId: string,
    fn: (tx: TenantTransaction) => Promise<T>,
    timeout?: number,
  ) {
    return this.tenantContext.run(tenantId, () =>
      this.prisma.tx(fn, timeout ? { timeout, maxWait: timeout } : undefined),
    );
  }

  async firmCodeTaken(firmCode: string): Promise<boolean> {
    const rows = await this.system.client.$queryRaw<
      { taken: boolean }[]
    >`SELECT platform_firm_code_taken(${firmCode}) AS taken`;
    return rows[0]?.taken === true;
  }

  async referenceProblems(refs: {
    countryCode?: string;
    currencyCode?: string;
    planId?: string | null;
  }): Promise<string[]> {
    // Global reference tables: no tenant context needed.
    const db = this.system.client;
    const problems: string[] = [];
    if (
      refs.countryCode &&
      !(await db.country.findUnique({ where: { isoCode: refs.countryCode } }))
    ) {
      problems.push(`Unknown country "${refs.countryCode}"`);
    }
    if (
      refs.currencyCode &&
      !(await db.currency.findUnique({ where: { code: refs.currencyCode } }))
    ) {
      problems.push(`Unknown currency "${refs.currencyCode}"`);
    }
    if (refs.planId) {
      const plan = await db.plan.findUnique({ where: { id: refs.planId } });
      if (!plan?.isActive) problems.push('Unknown or inactive plan');
    }
    return problems;
  }

  async provision(
    input: ProvisionTenantInput,
    invite: NewInvite,
    platformUserId: string | null,
    audit: InTransactionHook<ProvisionedTenant>,
  ): Promise<ProvisionedTenant> {
    // The id is chosen first: app.tenant_id must be the NEW tenant before its row is inserted
    // (the tenants policy checks "id" = app_current_tenant()).
    const [generated] = await this.system.client.$queryRaw<{ id: string }[]>`SELECT uuidv7() AS id`;
    const tenantId = generated!.id;
    try {
      return await this.inTenant(
        tenantId,
        async (tx) => {
          await tx.tenant.create({
            data: {
              id: tenantId,
              firmCode: input.firmCode,
              status: input.status,
              countryCode: input.countryCode,
              currencyCode: input.currencyCode,
              createdBy: platformUserId,
              ...tenantColumns(input),
            },
            select: { id: true },
          });
          await tx.tenantSettings.create({
            data: {
              tenantId,
              idleTimeoutMinutes: input.idleTimeoutMinutes,
              defaultLocale: input.defaultLocale,
            },
          });

          // Counters first (every code kind at 0), then the tenant's own client format, if any.
          // The people series takes its prefix from tenants.employeeCodePrefix.
          await tx.codeSequence.createMany({
            data: CODE_KINDS.map((kind) => ({ tenantId, kind, lastValue: 0 })),
          });
          if (input.codePrefixes.client) {
            await tx.codeFormat.create({
              data: {
                tenantId,
                kind: 'client',
                prefix: input.codePrefixes.client,
                digits: CODE_DIGITS,
                createdBy: platformUserId,
              },
            });
          }

          const roleIds = await this.seedRoles(tx, tenantId);
          const positionIds = await this.seedOrgChart(tx, tenantId, roleIds);
          await this.seedLookups(tx, tenantId);

          const country = await tx.country.findUniqueOrThrow({
            where: { isoCode: input.countryCode },
            select: { id: true },
          });
          const taxIds = Object.fromEntries(
            Object.entries({ PAN: input.pan, GSTIN: input.gstin }).filter(([, v]) => v),
          );
          const company = await tx.company.create({
            data: {
              tenantId,
              name: input.legalName,
              countryId: country.id,
              baseCurrencyCode: input.currencyCode,
              taxIds,
              fiscalYearStartMonth: input.fyStartMonth,
              timezone: input.timeZone,
            },
            select: { id: true },
          });
          const branch = await tx.branch.create({
            data: {
              tenantId,
              companyId: company.id,
              code: input.branch.code,
              name: input.branch.name,
              addressLine1: input.branch.addressLine1,
              addressLine2: input.branch.addressLine2,
              postalCode: input.branch.postalCode,
              countryId: country.id,
              timezone: input.timeZone,
            },
            select: { id: true },
          });

          // The owner: top position and role, all branches (the BOARD position), NO password
          // until the invite is accepted. No People record: creating one would issue the first
          // people code and fix the employee code prefix before the firm set it up.
          const owner = await tx.user.create({
            data: {
              tenantId,
              username: input.owner.username,
              email: input.owner.email,
              name: input.owner.name,
              phone: input.owner.phone,
              passwordHash: null,
              positionId: positionIds.get(OWNER_POSITION_CODE)!,
              homeBranchId: branch.id,
            },
            select: { id: true },
          });
          await tx.userRole.create({
            data: { tenantId, userId: owner.id, roleId: roleIds.get(OWNER_ROLE_KEY)! },
          });
          const createdInvite = await tx.tenantInvite.create({
            data: {
              tenantId,
              userId: owner.id,
              email: input.owner.email,
              tokenHash: invite.tokenHash,
              expiresAt: invite.expiresAt,
              createdBy: invite.createdBy,
            },
            select: { id: true },
          });

          const result: ProvisionedTenant = {
            tenantId,
            firmCode: input.firmCode,
            ownerUserId: owner.id,
            ownerUsername: input.owner.username,
            branchId: branch.id,
            inviteId: createdInvite.id,
          };
          await this.audit.executeIn(tx, {
            action: 'tenant.provisioned',
            entity: 'tenant',
            entityId: tenantId,
            changes: {
              firmCode: input.firmCode,
              employeeCodePrefix: input.employeeCodePrefix,
              platformUserId,
              roles: roleIds.size,
              positions: positionIds.size,
              branchId: branch.id,
              ownerUserId: owner.id,
            },
          });
          await audit(tx, result);
          return result;
        },
        PROVISION_TIMEOUT_MS,
      );
    } catch (error) {
      return mapIntegrityError(error, {
        unique: 'This Firm ID is already taken',
        reference: 'Unknown country, currency or plan',
      });
    }
  }

  private async seedRoles(tx: TenantTransaction, tenantId: string): Promise<Map<string, string>> {
    const permissions = await tx.permission.findMany({ select: { id: true, key: true } });
    const roleIds = new Map<string, string>();
    for (const role of ROLES) {
      const row = await tx.role.create({
        data: { tenantId, key: role.key, name: role.name, description: role.description },
        select: { id: true },
      });
      roleIds.set(role.key, row.id);
      const granted = permissions.filter((p) => role.permissions.has(p.key));
      if (granted.length) {
        await tx.rolePermission.createMany({
          data: granted.map((p) => ({ tenantId, roleId: row.id, permissionId: p.id })),
        });
      }
    }
    return roleIds;
  }

  private async seedOrgChart(
    tx: TenantTransaction,
    tenantId: string,
    roleIds: Map<string, string>,
  ): Promise<Map<string, string>> {
    const departmentIds = new Map<string, string>();
    for (const dept of DEPARTMENTS) {
      const row = await tx.orgDepartment.create({
        data: {
          tenantId,
          code: dept.code,
          name: dept.name,
          parentId: dept.parent ? departmentIds.get(dept.parent) : null,
        },
        select: { id: true },
      });
      departmentIds.set(dept.code, row.id);
    }
    const positionIds = new Map<string, string>();
    for (const pos of POSITIONS) {
      const row = await tx.orgPosition.create({
        data: {
          tenantId,
          code: pos.code,
          name: pos.name,
          departmentId: departmentIds.get(pos.department)!,
          parentPositionId: pos.parent ? positionIds.get(pos.parent) : null,
          roleId: roleIds.get(pos.role) ?? null,
          designationCode: pos.designationCode ?? null,
          seesAll: pos.seesAll ?? false,
          allBranches: pos.allBranches ?? false,
        },
        select: { id: true },
      });
      positionIds.set(pos.code, row.id);
    }
    return positionIds;
  }

  private async seedLookups(tx: TenantTransaction, tenantId: string): Promise<void> {
    for (const [index, type] of ORGANISATION_TYPES.entries()) {
      await tx.organisationType.create({
        data: {
          tenantId,
          key: type.key,
          label: type.label,
          sortOrder: index,
          code: await issueCode(tx, 'organisationType'),
        },
      });
    }
    for (const [index, law] of COMPLIANCE_LAWS.entries()) {
      await tx.complianceLaw.create({
        data: {
          tenantId,
          key: law.key,
          label: law.label,
          sortOrder: index,
          code: await issueCode(tx, 'work'),
        },
      });
    }
  }

  async list(query: TenantListQuery): Promise<TenantListPage> {
    const offset = (query.page - 1) * query.pageSize;
    const rows = await this.system.client.$queryRaw<ListRow[]>`
      SELECT * FROM platform_list_tenants(${query.search}, ${query.status}, ${query.pageSize}::int, ${offset}::int)`;
    return {
      rows: rows.map((row) => ({
        id: row.id,
        name: row.name,
        legalName: row.legalName,
        firmCode: row.firmCode,
        status: row.status,
        planId: row.planId,
        planCode: row.planCode,
        planName: row.planName,
        createdAt: row.createdAt,
        userCount: Number(row.userCount),
      })),
      total: rows.length ? Number(rows[0]!.totalCount) : await this.countAll(query),
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async labels(ids: string[]): Promise<TenantLabel[]> {
    if (!ids.length) return [];
    return this.system.client.$queryRaw<TenantLabel[]>`
      SELECT id, name, "firmCode" FROM platform_tenant_labels(${ids}::uuid[])`;
  }

  /** The total when the requested page is past the end (the function returns no rows then). */
  private async countAll(query: TenantListQuery): Promise<number> {
    if (query.page === 1) return 0;
    const rows = await this.system.client.$queryRaw<{ totalCount: bigint }[]>`
      SELECT "totalCount" FROM platform_list_tenants(${query.search}, ${query.status}, 1, 0)`;
    return rows.length ? Number(rows[0]!.totalCount) : 0;
  }

  async detail(tenantId: string): Promise<TenantDetail | null> {
    return this.inTenant(tenantId, async (tx) => {
      const row = await findTenant(tx, tenantId);
      if (!row) return null;
      const [users, branches, prefixLocked, invite] = await Promise.all([
        tx.user.count({ where: { deletedAt: null } }),
        tx.branch.count({ where: { deletedAt: null } }),
        peopleCodeIssued(tx),
        tx.tenantInvite.findFirst({
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            email: true,
            createdAt: true,
            expiresAt: true,
            usedAt: true,
            revokedAt: true,
            user: {
              select: { id: true, name: true, username: true, email: true, passwordHash: true },
            },
          },
        }),
      ]);
      const { user: owner, ...latestInvite } = invite ?? { user: null };
      return {
        ...settingsOf(row),
        id: row.id,
        firmCode: row.firmCode,
        status: row.status,
        employeeCodePrefixLocked: prefixLocked,
        countryCode: row.countryCode,
        currencyCode: row.currencyCode,
        version: row.version,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        plan: row.plan,
        counts: { users, branches },
        owner: owner
          ? {
              id: owner.id,
              name: owner.name,
              username: owner.username,
              email: owner.email,
              hasPassword: owner.passwordHash !== null,
            }
          : null,
        latestInvite: invite ? (latestInvite as TenantDetail['latestInvite']) : null,
      };
    });
  }

  async update(
    tenantId: string,
    expectedVersion: number,
    input: TenantSettingsInput,
    audit: InTransactionHook<TenantChange>,
  ): Promise<TenantChange | null> {
    return this.inTenant(tenantId, async (tx) => {
      const row = await findTenant(tx, tenantId);
      if (!row) return null;
      if (row.status === 'TRIAL' && !input.trialEndsAt) {
        throw new ValidationError('A trial tenant needs a trial end date', 'TRIAL_END_REQUIRED');
      }
      if (input.employeeCodePrefix !== row.employeeCodePrefix && (await peopleCodeIssued(tx))) {
        throw new ConflictError(
          'The employee code prefix cannot change: this tenant already has employee codes.',
          'CODE_PREFIX_LOCKED',
        );
      }
      // Optimistic lock: the write only happens when nobody saved since the caller loaded the
      // tenant. Every settings save bumps the version, even one that only changes tenant_settings.
      const written = await tx.tenant.updateMany({
        where: { id: tenantId, version: expectedVersion, deletedAt: null },
        data: { ...tenantColumns(input), version: { increment: 1 } },
      });
      if (written.count !== 1) throw staleTenant();
      await tx.tenantSettings.upsert({
        where: { tenantId },
        update: {
          idleTimeoutMinutes: input.idleTimeoutMinutes,
          defaultLocale: input.defaultLocale,
        },
        create: {
          tenantId,
          idleTimeoutMinutes: input.idleTimeoutMinutes,
          defaultLocale: input.defaultLocale,
        },
      });
      const change: TenantChange = {
        tenantId,
        before: snapshot(settingsOf(row)),
        after: snapshot(input),
      };
      await this.audit.executeIn(tx, {
        action: 'tenant.settings.updated',
        entity: 'tenant',
        entityId: tenantId,
        changes: { before: change.before, after: change.after },
      });
      await audit(tx, change);
      return change;
    });
  }

  async setStatus(
    tenantId: string,
    to: TenantStatus,
    allowedFrom: readonly TenantStatus[],
    reason: string,
    audit: InTransactionHook<TenantStatusChange>,
  ): Promise<TenantStatusChange | null> {
    return this.inTenant(tenantId, async (tx) => {
      const row = await tx.tenant.findFirst({
        where: { id: tenantId, deletedAt: null },
        select: { status: true, trialEndsAt: true },
      });
      if (!row) return null;
      if (!allowedFrom.includes(row.status)) {
        throw new ConflictError(
          `A ${row.status.toLowerCase()} tenant cannot become ${to.toLowerCase()}`,
          'INVALID_STATUS_CHANGE',
        );
      }
      const now = utcNow();
      await tx.tenant.update({ where: { id: tenantId }, data: { status: to } });
      // Blocked tenants lose every session at once (the per-request check also refuses them).
      let revokedSessions = 0;
      if (!canSignIn(to, row.trialEndsAt, now)) {
        const revoked = await tx.session.updateMany({
          where: { revokedAt: null },
          data: { revokedAt: now, revokedReason: `tenant_${to.toLowerCase()}` },
        });
        revokedSessions = revoked.count;
      }
      const change: TenantStatusChange = { tenantId, from: row.status, to, revokedSessions };
      await this.audit.executeIn(tx, {
        action: 'tenant.status.changed',
        entity: 'tenant',
        entityId: tenantId,
        changes: { from: row.status, to, reason, revokedSessions },
      });
      await audit(tx, change);
      return change;
    });
  }

  async reissueOwnerInvite(
    tenantId: string,
    invite: NewInvite,
    audit: InTransactionHook<IssuedInvite>,
  ): Promise<IssuedInvite | null> {
    return this.inTenant(tenantId, async (tx) => {
      const tenant = await tx.tenant.findFirst({
        where: { id: tenantId, deletedAt: null },
        select: { id: true },
      });
      if (!tenant) return null;
      const latest = await tx.tenantInvite.findFirst({
        orderBy: { createdAt: 'desc' },
        select: {
          user: {
            select: { id: true, email: true, passwordHash: true, status: true, deletedAt: true },
          },
        },
      });
      const owner = latest?.user;
      if (!owner || owner.deletedAt || owner.status !== 'ACTIVE') {
        throw new ConflictError('This tenant has no active owner to invite', 'NO_OWNER');
      }
      if (owner.passwordHash) {
        throw new ConflictError('The owner has already set a password', 'OWNER_ALREADY_ACTIVE');
      }
      const now = utcNow();
      const revoked = await tx.tenantInvite.updateMany({
        where: { userId: owner.id, usedAt: null, revokedAt: null },
        data: { revokedAt: now },
      });
      const created = await tx.tenantInvite.create({
        data: {
          tenantId,
          userId: owner.id,
          email: owner.email,
          tokenHash: invite.tokenHash,
          expiresAt: invite.expiresAt,
          createdBy: invite.createdBy,
        },
        select: { id: true },
      });
      const issued: IssuedInvite = {
        inviteId: created.id,
        tenantId,
        userId: owner.id,
        email: owner.email,
        revokedInvites: revoked.count,
      };
      await this.audit.executeIn(tx, {
        action: 'tenant.invite.issued',
        entity: 'user',
        entityId: owner.id,
        changes: { inviteId: created.id, revokedInvites: revoked.count },
      });
      await audit(tx, issued);
      return issued;
    });
  }

  /**
   * The tenant that owns an invite token hash (SECURITY DEFINER function: returns only the id).
   * The invite itself is then read under RLS in that tenant's context.
   */
  private async inviteTenant(tokenHash: string): Promise<string | null> {
    const rows = await this.system.client.$queryRaw<{ tenantId: string | null }[]>`
      SELECT invite_tenant_by_token_hash(${tokenHash})::text AS "tenantId"`;
    return rows[0]?.tenantId ?? null;
  }

  async findOpenInvite(tokenHash: string, now: Date): Promise<InviteSummary | null> {
    const tenantId = await this.inviteTenant(tokenHash);
    if (!tenantId) return null;
    return this.inTenant(tenantId, async (tx) => {
      const invite = await tx.tenantInvite.findFirst({
        where: OPEN_INVITE(tokenHash, now),
        select: {
          email: true,
          expiresAt: true,
          user: { select: { name: true, username: true } },
          tenant: { select: { name: true, firmCode: true, status: true, trialEndsAt: true } },
        },
      });
      // A suspended or cancelled firm (or an ended trial) cannot onboard its owner either.
      if (!invite || !canSignIn(invite.tenant.status, invite.tenant.trialEndsAt, now)) return null;
      return {
        email: invite.email,
        name: invite.user.name,
        tenantName: invite.tenant.name,
        firmCode: invite.tenant.firmCode,
        username: invite.user.username,
        expiresAt: invite.expiresAt,
      };
    });
  }

  async redeemInvite(
    tokenHash: string,
    passwordHash: string,
    now: Date,
    ip: string | null,
  ): Promise<boolean> {
    const tenantId = await this.inviteTenant(tokenHash);
    if (!tenantId) return false;
    return this.inTenant(tenantId, async (tx) => {
      const invite = await tx.tenantInvite.findFirst({
        where: OPEN_INVITE(tokenHash, now),
        select: { id: true, userId: true },
      });
      if (!invite) return false;
      // Single use, even with two parallel requests: only one update matches.
      const used = await tx.tenantInvite.updateMany({
        where: { id: invite.id, usedAt: null, revokedAt: null },
        data: { usedAt: now },
      });
      if (used.count !== 1) return false;
      await tx.user.update({
        where: { id: invite.userId },
        data: { passwordHash, mustChangePassword: false, failedLoginCount: 0, lockedUntil: null },
      });
      await this.audit.executeIn(tx, {
        action: 'auth.invite.accepted',
        entity: 'user',
        entityId: invite.userId,
        userId: invite.userId,
        changes: { inviteId: invite.id },
        ip,
      });
      return true;
    });
  }
}
