import { AppError } from '../../../core/errors/app-error.js';
import { COMMON_PASSWORDS } from './common-passwords.js';

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;
/** Minimum length in the `relaxed` policy (TESTING ONLY), the only rule it keeps. */
export const RELAXED_PASSWORD_MIN_LENGTH = 6;

export const PASSWORD_POLICY_MODES = ['strict', 'relaxed'] as const;
/**
 * `strict` (default): the full policy below. `relaxed` (TESTING ONLY, env PASSWORD_POLICY):
 * any password of RELAXED_PASSWORD_MIN_LENGTH to PASSWORD_MAX_LENGTH characters. Applies to
 * tenant AND platform users everywhere a password is chosen (create, invite, change, reset, CLI,
 * seed). Turn it off before real data.
 */
export type PasswordPolicyMode = (typeof PASSWORD_POLICY_MODES)[number];

/**
 * The active mode from PASSWORD_POLICY. Read from the environment (not AppConfig) so the pure
 * policy works the same in the API, the CLI and the seed; the API and CLI validate the value at
 * startup (env schema), and anything other than `relaxed` means `strict` (fails safe).
 */
export function activePasswordPolicy(env: NodeJS.ProcessEnv = process.env): PasswordPolicyMode {
  return env.PASSWORD_POLICY?.trim().toLowerCase() === 'relaxed' ? 'relaxed' : 'strict';
}

/** What the sign-in UIs show (GET .../auth/password-policy). No secret in it. */
export interface PasswordPolicyInfo {
  mode: PasswordPolicyMode;
  minLength: number;
  maxLength: number;
  hint: string;
}

export function describePasswordPolicy(
  mode: PasswordPolicyMode = activePasswordPolicy(),
): PasswordPolicyInfo {
  return mode === 'relaxed'
    ? {
        mode,
        minLength: RELAXED_PASSWORD_MIN_LENGTH,
        maxLength: PASSWORD_MAX_LENGTH,
        hint: `${RELAXED_PASSWORD_MIN_LENGTH}+ characters (testing mode)`,
      }
    : {
        mode,
        minLength: PASSWORD_MIN_LENGTH,
        maxLength: PASSWORD_MAX_LENGTH,
        hint: `${PASSWORD_MIN_LENGTH}+ characters: upper, lower, digit, symbol`,
      };
}

export class WeakPasswordError extends AppError {
  constructor(readonly problems: string[]) {
    super('WEAK_PASSWORD', `Password is not strong enough: ${problems.join('; ')}.`, 400);
  }
}

export interface PasswordSubject {
  username?: string | null;
  email?: string | null;
  name?: string;
}

/** Everything wrong with `password`; empty when it is acceptable. Enforced on the server. */
export function passwordProblems(
  password: string,
  subject: PasswordSubject = {},
  mode: PasswordPolicyMode = activePasswordPolicy(),
): string[] {
  const problems: string[] = [];
  if (mode === 'relaxed') {
    if (password.length < RELAXED_PASSWORD_MIN_LENGTH) {
      problems.push(`use at least ${RELAXED_PASSWORD_MIN_LENGTH} characters`);
    }
    if (password.length > PASSWORD_MAX_LENGTH) {
      problems.push(`use at most ${PASSWORD_MAX_LENGTH} characters`);
    }
    return problems;
  }
  if (password.length < PASSWORD_MIN_LENGTH) {
    problems.push(`use at least ${PASSWORD_MIN_LENGTH} characters`);
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    problems.push(`use at most ${PASSWORD_MAX_LENGTH} characters`);
  }
  if (!/[a-z]/.test(password)) problems.push('add a lower-case letter');
  if (!/[A-Z]/.test(password)) problems.push('add an upper-case letter');
  if (!/[0-9]/.test(password)) problems.push('add a digit');
  if (!/[^A-Za-z0-9]/.test(password)) problems.push('add a symbol');

  const lower = password.toLowerCase();
  if (
    COMMON_PASSWORDS.some((word) => lower === word || (word.length >= 6 && lower.includes(word)))
  ) {
    problems.push('it is too common');
  }
  const email = subject.email?.trim().toLowerCase();
  if (email) {
    const local = email.split('@')[0] ?? '';
    if (lower === email || (local.length >= 4 && lower.includes(local))) {
      problems.push('it must not contain your email');
    }
  }
  const username = subject.username?.trim().toLowerCase();
  if (username && username.length >= 4 && lower.includes(username)) {
    problems.push('it must not contain your username');
  }
  for (const part of (subject.name ?? '').toLowerCase().split(/\s+/)) {
    if (part.length >= 4 && lower.includes(part)) {
      problems.push('it must not contain your name');
      break;
    }
  }
  return problems;
}

/** Throws a 400 `WEAK_PASSWORD` listing every problem. */
export function assertStrongPassword(
  password: string,
  subject: PasswordSubject = {},
  mode: PasswordPolicyMode = activePasswordPolicy(),
): void {
  const problems = passwordProblems(password, subject, mode);
  if (problems.length) throw new WeakPasswordError(problems);
}
