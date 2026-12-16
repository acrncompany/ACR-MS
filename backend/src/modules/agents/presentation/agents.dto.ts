import { z } from 'zod';

const text = (max: number) => z.string().trim().min(1).max(max);

/** The code and tenantId are server-made: unknown keys are rejected. */
export const agentSchema = z
  .object({
    name: text(150),
    address: text(500),
    phone: z
      .string()
      .trim()
      .min(5)
      .max(30)
      .regex(/^[0-9+()\-\s.,/]+$/, 'Enter a valid phone number'),
    email: z
      .union([z.literal(''), z.string().trim().max(200).email()])
      .optional()
      .transform((v) => (v ? v : null)),
  })
  .strict();

export const listAgentsQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((v) => (v ? v : null)),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export type AgentDto = z.infer<typeof agentSchema>;
export type ListAgentsQuery = z.infer<typeof listAgentsQuerySchema>;
