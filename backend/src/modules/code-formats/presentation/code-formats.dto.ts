import { z } from 'zod';

/** Prefix and digits only: the number itself is the server's counter and is never settable. */
export const saveCodeFormatSchema = z
  .object({
    prefix: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9_-]{0,10}$/, 'Prefix: up to 10 capital letters, digits, "-" or "_"'),
    digits: z.number().int().min(1).max(8),
  })
  .strict();

export type SaveCodeFormatDto = z.infer<typeof saveCodeFormatSchema>;
