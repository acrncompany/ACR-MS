import { z } from 'zod';

/** YYYY-MM-DD that is a real calendar date. */
const isoDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine(
    (s) =>
      !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) &&
      new Date(`${s}T00:00:00Z`).toISOString().startsWith(s),
    'Not a valid date',
  );
/** A date field of the sheet: '' = not set. */
const day = z.union([z.literal(''), isoDay]);
const text = (max: number) => z.string().trim().max(max);
const optionalUuid = z.union([z.literal(''), z.string().uuid()]);
const amount = z.number().min(0).max(1_000_000_000_000).nullable();

const contact = z.object({ name: text(150), phone: text(30), email: text(200) }).strict();
const pendingBill = z.object({ ref: text(100), amount }).strict();
const handedDocument = z.object({ name: text(200), receivedOn: day }).strict();
const returnedItem = z.object({ name: text(200), returnedOn: day }).strict();

/** "Nature of work": one or more works of the Works master, each once. */
const workIds = z
  .array(z.string().uuid())
  .min(1, 'Choose at least one nature of work')
  .max(50)
  .refine((ids) => new Set(ids).size === ids.length, 'A work is chosen twice');

const filing = z
  .object({
    itFiledDate: day,
    ackNo: text(100),
    udin: text(100),
    udinDate: day,
    itrVSentDate: day,
    itVerified: z.enum(['yes', 'no', '']),
    itVerifiedMode: text(100),
    itVerifiedDate: day,
  })
  .strict();

const tax = z
  .object({
    kind: z.enum(['payable', 'refund', '']),
    amount,
    fy: text(20),
    paymentDate: day,
    paymentMode: text(100),
    receiptDate: day,
    receiptMode: text(100),
  })
  .strict();

const delivery = z
  .object({
    mode: text(100),
    items: text(500),
    date: day,
    receiverName: text(150),
    receiverPhone: text(30),
    invoiceNo: text(100),
    invoiceAmount: amount,
    receiptAmount: amount,
    receiptDate: day,
    receiptMode: text(100),
  })
  .strict();

const intakeFields = {
  receivedDate: day,
  assignDate: day,
  targetDate: day,
  agentId: optionalUuid,
  mobile: text(30),
  others: text(500),
  contacts: z.array(contact).max(50),
  workIds,
  requirements: z.array(text(500)).max(50),
  pendingBills: z.array(pendingBill).max(50),
  documents: z.array(handedDocument).max(100),
  returned: z.array(returnedItem).max(100),
};

/**
 * POST /worksheets. The Work No., id, stage, creator and history are server-made: unknown keys
 * (workNo, tenantId, stage, ...) are rejected.
 */
export const createWorksheetSchema = z
  .object({ clientId: z.string().uuid(), ...intakeFields })
  .partial({
    receivedDate: true,
    assignDate: true,
    targetDate: true,
    agentId: true,
    mobile: true,
    others: true,
    contacts: true,
    requirements: true,
    pendingBills: true,
    documents: true,
    returned: true,
  })
  .strict()
  .transform((v) => ({
    clientId: v.clientId,
    workIds: v.workIds,
    receivedDate: v.receivedDate ?? '',
    assignDate: v.assignDate ?? '',
    targetDate: v.targetDate ?? '',
    agentId: v.agentId ?? '',
    mobile: v.mobile ?? '',
    others: v.others ?? '',
    contacts: v.contacts ?? [],
    requirements: v.requirements ?? [],
    pendingBills: v.pendingBills ?? [],
    documents: v.documents ?? [],
    returned: v.returned ?? [],
  }));

/**
 * PATCH /worksheets/:id: the editable sections. The server keeps only what the caller's stage
 * allows and ignores the rest.
 */
export const saveWorksheetSchema = z
  .object({
    clientId: z.string().uuid(),
    ...intakeFields,
    filing,
    tax,
    delivery,
    documentation: z
      .object({
        checklist: z.array(z.object({ label: text(200), done: z.boolean() }).strict()).max(50),
        folderLocations: z.array(text(500)).max(50),
      })
      .strict(),
  })
  .partial()
  .strict();

export const actionSchema = z
  .object({
    comment: text(2000).optional(),
    targetDate: isoDay.optional(),
    assigneeId: z.string().uuid().optional(),
  })
  .strict();

export const reassignSchema = z
  .object({
    slot: z.enum(['ops', 'tl', 'tm']),
    assigneeId: z.string().uuid(),
    reason: text(2000).min(1, 'A reason is required'),
  })
  .strict();

export const retargetSchema = z
  .object({
    targetDate: isoDay,
    reason: text(2000).min(1, 'A reason is required'),
  })
  .strict();

export const credentialRevealSchema = z.object({ fieldLabel: text(100).min(1) }).strict();

export const actionKeySchema = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/);

export type CreateWorksheetDto = z.infer<typeof createWorksheetSchema>;
export type SaveWorksheetDto = z.infer<typeof saveWorksheetSchema>;
export type ActionDto = z.infer<typeof actionSchema>;
export type ReassignDto = z.infer<typeof reassignSchema>;
export type RetargetDto = z.infer<typeof retargetSchema>;
export type CredentialRevealDto = z.infer<typeof credentialRevealSchema>;
