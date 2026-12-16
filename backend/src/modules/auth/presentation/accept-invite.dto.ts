import { z } from 'zod';
import { PASSWORD_MAX_LENGTH } from '../domain/password-policy.js';

const token = z
  .string()
  .min(20)
  .max(200)
  .regex(/^[A-Za-z0-9_-]+$/);

export const inspectInviteSchema = z.object({ token }).strict();
export type InspectInviteDto = z.infer<typeof inspectInviteSchema>;

/** Strength is checked by the server-side policy (it needs the owner's email and name). */
export const acceptInviteSchema = z
  .object({ token, password: z.string().min(1).max(PASSWORD_MAX_LENGTH) })
  .strict();
export type AcceptInviteDto = z.infer<typeof acceptInviteSchema>;
