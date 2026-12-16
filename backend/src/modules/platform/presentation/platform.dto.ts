import { z } from 'zod';
import { PASSWORD_MAX_LENGTH } from '../../auth/domain/password-policy.js';
import {
  DATE_FORMATS,
  DEFAULT_EMPLOYEE_CODE_PREFIX,
  EMPLOYEE_CODE_PREFIX_PATTERN,
  FIRM_CODE_PATTERN,
} from '../../tenant/domain/tenant-defaults.js';
import { USERNAME_PATTERN } from '../../user/domain/username.js';
import { TENANT_STATUSES } from '../../tenant/domain/tenant-status.js';

/** Optional text: trimmed, empty = null. */
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => (value ? value : null));
const text = (max: number) => z.string().trim().min(1).max(max);
const optPositiveInt = (max: number) =>
  z
    .number()
    .int()
    .min(1)
    .max(max)
    .nullish()
    .transform((v) => v ?? null);
const optUpper = (pattern: RegExp, message: string) =>
  z
    .string()
    .trim()
    .toUpperCase()
    .nullish()
    .transform((value) => (value ? value : null))
    .refine((value) => value === null || pattern.test(value), message);

export const platformLoginSchema = z
  .object({ email: z.email(), password: z.string().min(1) })
  .strict();
export type PlatformLoginDto = z.infer<typeof platformLoginSchema>;

export const platformChangePasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH),
    newPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH),
  })
  .strict();
export type PlatformChangePasswordDto = z.infer<typeof platformChangePasswordSchema>;

const employeeCodePrefix = z
  .string()
  .trim()
  .toUpperCase()
  .regex(EMPLOYEE_CODE_PREFIX_PATTERN, 'Employee code prefix: 2 to 10 capital letters or digits');

/** Editable tenant settings (create and update). No tenantId, Firm ID or status here. */
const settingsShape = {
  name: text(120),
  legalName: text(200),
  /** Locked (409 CODE_PREFIX_LOCKED) once the tenant issued a people code. */
  employeeCodePrefix,
  timeZone: text(64),
  dateFormat: z.enum(DATE_FORMATS),
  fyStartMonth: z.number().int().min(1).max(12),
  addressLine1: optText(200),
  addressLine2: optText(200),
  city: optText(100),
  state: optText(100),
  postalCode: optText(20),
  pan: optUpper(/^[A-Z0-9]{1,20}$/, 'PAN: letters and digits only'),
  gstin: optUpper(/^[A-Z0-9]{1,20}$/, 'GSTIN: letters and digits only'),
  planId: z
    .uuid()
    .nullish()
    .transform((v) => v ?? null),
  trialEndsAt: z.iso
    .datetime({ offset: true })
    .nullish()
    .transform((v) => (v ? new Date(v) : null)),
  billingName: optText(120),
  billingEmail: z
    .email()
    .transform((v) => v.toLowerCase())
    .nullish()
    .transform((v) => v ?? null),
  billingPhone: optText(30),
  maxUsers: optPositiveInt(1_000_000),
  maxBranches: optPositiveInt(100_000),
  maxStorageMb: optPositiveInt(100_000_000),
  enabledModules: z
    .array(z.string().min(1).max(40))
    .min(1, 'Enable at least one module')
    .transform((list) => [...new Set(list)]),
  passwordRules: z
    .object({ minLength: z.number().int().min(12).max(PASSWORD_MAX_LENGTH).optional() })
    .strict()
    .default({}),
  primaryColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Colour: #RRGGBB')
    .nullish()
    .transform((v) => v ?? null),
  idleTimeoutMinutes: optPositiveInt(1440),
  defaultLocale: z.string().regex(/^[a-z]{2,3}(-[A-Z]{2})?$/, 'Locale like en or en-IN'),
};

/** `version` = the tenant's version from GET detail (optimistic lock; 409 STALE_TENANT if stale). */
export const updateTenantSchema = z
  .object({ ...settingsShape, version: z.number().int().min(1) })
  .strict();
export type UpdateTenantDto = z.infer<typeof updateTenantSchema>;

export const createTenantSchema = z
  .object({
    ...settingsShape,
    /** The Firm ID: stored upper case, so it is case-insensitive at sign-in. */
    firmCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(FIRM_CODE_PATTERN, 'Firm ID: 3 to 12 capital letters (A-Z) or digits (0-9)'),
    employeeCodePrefix: employeeCodePrefix.default(DEFAULT_EMPLOYEE_CODE_PREFIX),
    status: z.enum(['TRIAL', 'ACTIVE']),
    countryCode: z.string().regex(/^[A-Z]{2}$/),
    currencyCode: z.string().regex(/^[A-Z]{3}$/),
    codePrefixes: z
      .object({
        client: optUpper(
          /^[A-Z0-9_-]{1,10}$/,
          'Prefix: up to 10 capital letters, digits, "-" or "_"',
        ),
      })
      .strict()
      .default({ client: null }),
    branch: z
      .object({
        code: z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^[A-Z0-9_-]{1,20}$/, 'Branch code: up to 20 capital letters, digits, "-" or "_"'),
        name: text(120),
        addressLine1: optText(200),
        addressLine2: optText(200),
        postalCode: optText(20),
      })
      .strict(),
    owner: z
      .object({
        name: text(120),
        /** The owner's sign-in name (the owner has no People record, so it is required). */
        username: z
          .string()
          .trim()
          .toLowerCase()
          .regex(USERNAME_PATTERN, 'Username: 3 to 64 letters, digits, ".", "_", "-" or "@"'),
        /** Contact only: never used to sign in. */
        email: z
          .email()
          .transform((v) => v.toLowerCase())
          .nullish()
          .transform((v) => v ?? null),
        phone: optText(30),
      })
      .strict(),
  })
  .strict();
export type CreateTenantDto = z.infer<typeof createTenantSchema>;

export const listTenantsQuerySchema = z
  .object({
    search: optText(100),
    status: z
      .enum(TENANT_STATUSES)
      .nullish()
      .transform((v) => v ?? null),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(200).default(50),
  })
  .strict();
export type ListTenantsQueryDto = z.infer<typeof listTenantsQuerySchema>;

export const pageQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(200).default(50),
  })
  .strict();

const optUuid = z
  .uuid()
  .nullish()
  .transform((v) => v ?? null);

/** GET /platform-api/v1/audit: newest first, paged; every filter optional (exact match). */
export const auditQuerySchema = z
  .object({
    tenantId: optUuid,
    actorId: optUuid,
    action: z
      .string()
      .trim()
      .max(100)
      .regex(/^[a-z0-9_.-]*$/, 'Unknown action')
      .nullish()
      .transform((v) => v || null),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(200).default(50),
  })
  .strict();
export type AuditQueryDto = z.infer<typeof auditQuerySchema>;

export const firmCodeQuerySchema = z
  .object({ firmCode: z.string().trim().toUpperCase().min(1).max(64) })
  .strict();

export const reasonSchema = z.object({ reason: z.string().trim().min(3).max(500) }).strict();
export type ReasonDto = z.infer<typeof reasonSchema>;
