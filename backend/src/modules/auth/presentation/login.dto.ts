import { z } from 'zod';

/**
 * Firm ID (firmCode), username and password. Both names are case-insensitive (normalised on the
 * server). Strict: an `email`, a `tenantId` or any other unknown key is rejected; email is never a
 * sign-in name, and the tenant comes only from the Firm ID lookup on the server.
 */
export const loginSchema = z
  .object({
    firmCode: z.string().trim().min(1).max(64),
    username: z.string().trim().min(1).max(254),
    password: z.string().min(1),
  })
  .strict();

export type LoginDto = z.infer<typeof loginSchema>;
