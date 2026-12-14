import { z } from 'zod';
import {
  isCredentialField,
  CREDENTIAL_VALUE_MAX_LENGTH,
} from '../../credentials/domain/credential-fields.js';

/** '' and whitespace become null, so an empty form field clears an optional value. */
const optionalText = (max: number) =>
  z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().trim().max(max).nullable().default(null),
  );

const requiredText = (label: string, max: number) =>
  z
    .string({ message: `${label} is required` })
    .trim()
    .min(1, `${label} is required`)
    .max(max);

const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PHONE = /^[0-9+\-\s]{8,15}$/;
/** CIN (21 characters), LLPIN (AAA-1234) or ICAI Firm Registration Number (6 digits and a letter). */
const CIN_FRN = /^([LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}|[A-Z]{3}-[0-9]{4}|[0-9]{6}[A-Z]?)$/;

const phone = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
  z.string().trim().regex(PHONE, 'Enter a valid phone number').nullable().default(null),
);
const requiredPhone = z
  .string({ message: 'Phone is required' })
  .trim()
  .min(1, 'Phone is required')
  .regex(PHONE, 'Enter a valid phone number');
const email = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
  z.string().trim().toLowerCase().email().max(254).nullable().default(null),
);

const isoDate = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
    .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)), 'Not a real date')
    .refine((s) => s <= new Date().toISOString().slice(0, 10), 'Date cannot be in the future')
    .nullable()
    .default(null),
);

const director = z
  .object({
    name: z.string().trim().min(1).max(120),
    designation: optionalText(100),
    mobile: phone,
    email,
  })
  .strict();

const lawKeys = z
  .array(z.string().trim().min(1).max(50))
  .max(100)
  .default([])
  .transform((keys) => [...new Set(keys)]);

const commonFields = {
  name: z.string().trim().min(1).max(200),
  city: requiredText('City', 100),
  district: requiredText('District', 100),
  pinCode: z.number({ message: 'PIN is required' }).int().min(1000).max(999999999),
  state: requiredText('State', 100),
  country: requiredText('Country', 100),
  landmark: optionalText(200),
  email,
  phone: requiredPhone,
  pan: z.string().trim().toUpperCase().regex(PAN, 'PAN looks like AABCK4521M'),
  lawKeys,
};

const upper = (v: unknown) =>
  typeof v === 'string' && v.trim() === ''
    ? null
    : typeof v === 'string'
      ? v.trim().toUpperCase()
      : v;

const individualFields = {
  ...commonFields,
  clientType: z.literal('individual'),
  dateOfBirth: isoDate,
};

const corporateFields = {
  ...commonFields,
  clientType: z.literal('corporate'),
  organisationType: z.string().trim().min(1).max(50),
  cinFrn: z.preprocess(
    upper,
    z.string().regex(CIN_FRN, 'Not a valid CIN, LLPIN or FRN').nullable().default(null),
  ),
  incorporationDate: isoDate,
  gstin: z.preprocess(
    upper,
    z
      .string()
      .regex(GSTIN, 'GSTIN has 15 characters, e.g. 32AABCK4521M1ZA')
      .nullable()
      .default(null),
  ),
  directors: z.array(director).max(50).default([]),
};

/** GSTIN characters 3 to 12 are the PAN of the taxpayer. */
const gstinMatchesPan = (v: { pan: string; gstin?: string | null }): boolean =>
  !v.gstin || v.gstin.slice(2, 12) === v.pan;
const gstinPanMessage = { message: 'The GSTIN does not contain this PAN', path: ['gstin'] };

const branch = { branchId: z.string().uuid().optional() };
const individualSchema = z.object(individualFields).strict();
const corporateSchema = z.object(corporateFields).strict().refine(gstinMatchesPan, gstinPanMessage);
const createIndividualSchema = z.object({ ...individualFields, ...branch }).strict();
const createCorporateSchema = z
  .object({ ...corporateFields, ...branch })
  .strict()
  .refine(gstinMatchesPan, gstinPanMessage);

/** The client type decides the shape; fields of the other type (e.g. gstin on an individual) are rejected. */
export const createClientSchema = z.discriminatedUnion('clientType', [
  createIndividualSchema,
  createCorporateSchema,
]);

/** The client code, id, branch and status are not editable: unknown keys are rejected. */
export const updateClientSchema = z.discriminatedUnion('clientType', [
  individualSchema,
  corporateSchema,
]);

export const listClientsQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((v) => (v ? v : null)),
  active: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? null : v === 'true')),
  clientType: z
    .enum(['individual', 'corporate'])
    .optional()
    .transform((v) => v ?? null),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const setActiveSchema = z.object({ active: z.boolean() }).strict();

export const setCredentialSchema = z
  .object({
    key: z.string().refine(isCredentialField, 'Unknown credential field'),
    /** Write-only. An empty string clears the stored value. */
    value: z.string().max(CREDENTIAL_VALUE_MAX_LENGTH),
  })
  .strict();

export const revealCredentialSchema = z
  .object({
    key: z.string().refine(isCredentialField, 'Unknown credential field'),
    /** The signed-in user's CURRENT password (re-authentication). */
    password: z.string().min(1).max(128),
    worksheetId: z.string().max(64).nullable().optional(),
  })
  .strict();

export type CreateClientDto = z.infer<typeof createClientSchema>;
export type UpdateClientDto = z.infer<typeof updateClientSchema>;
export type ListClientsQuery = z.infer<typeof listClientsQuerySchema>;
export type SetActiveDto = z.infer<typeof setActiveSchema>;
export type SetCredentialDto = z.infer<typeof setCredentialSchema>;
export type RevealCredentialDto = z.infer<typeof revealCredentialSchema>;
