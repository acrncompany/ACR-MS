import { z } from 'zod';

const jwtSecret = (name: string) =>
  z
    .string()
    .min(32, `${name} must be at least 32 characters`)
    .refine(
      (value) => !/^(change-?me|<)/i.test(value),
      `${name} must not be the example placeholder`,
    );

/** An http(s) origin: scheme, host and optional port, nothing else (a trailing slash is dropped). */
const origin = (name: string) =>
  z
    .string()
    .transform((value) => value.trim().replace(/\/+$/, ''))
    .refine((value) => {
      try {
        const url = new URL(value);
        return /^https?:$/.test(url.protocol) && url.origin === value;
      } catch {
        return false;
      }
    }, `${name} must be an origin such as https://app.example.com (no path)`);

const duration = (name: string) =>
  z.string().regex(/^\d+[smhd]$/, `${name} must look like 15m, 1h or 900s`);

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    DATABASE_URL: z.string().min(1),
    /**
     * Folder of the Prisma migrations this build ships. At startup the backend compares it with
     * the database and refuses to start on pending, unknown (database newer) or failed ones.
     */
    MIGRATIONS_DIR: z.string().min(1).default('prisma/migrations'),
    /**
     * Which database this env file targets: `local` (default) or `vps` (the VPS database through
     * an SSH tunnel, see .env.vps.example). With `vps` the dev-only demo script and the e2e tests
     * refuse to run.
     */
    DB_TARGET: z.enum(['local', 'vps']).default('local'),
    // No default on purpose: the secret must come from the environment.
    JWT_SECRET: jwtSecret('JWT_SECRET'),
    /** Access token lifetime, e.g. 900s, 15m, 1h, 1d. */
    JWT_EXPIRES_IN: duration('JWT_EXPIRES_IN').default('15m'),
    /**
     * Origin of the tenant web app, the SAME for every firm (the firm is chosen by its Firm ID at
     * sign-in), e.g. http://localhost:4300 or https://acrms.example.com. Owner invite links are
     * APP_URL/accept-invite#<token>. One of the two CORS origins.
     */
    APP_URL: origin('APP_URL'),
    /**
     * Origin of the platform (super admin) app, e.g. http://platform.localhost:4301. The platform
     * API (/platform-api) answers only when the request Host (and Origin, when sent) match it.
     * The other CORS origin. Own JWT secret (must differ from JWT_SECRET), audience and cookie.
     */
    PLATFORM_ORIGIN: origin('PLATFORM_ORIGIN'),
    PLATFORM_JWT_SECRET: jwtSecret('PLATFORM_JWT_SECRET'),
    PLATFORM_JWT_EXPIRES_IN: duration('PLATFORM_JWT_EXPIRES_IN').default('15m'),
    PLATFORM_REFRESH_COOKIE_NAME: z
      .string()
      .regex(/^[A-Za-z0-9_-]+$/)
      .default('acrms_prt'),
    /** Sliding refresh-token lifetime, hard session cap and idle logout of platform sessions. */
    PLATFORM_REFRESH_TOKEN_DAYS: z.coerce.number().int().min(1).default(1),
    PLATFORM_SESSION_MAX_DAYS: z.coerce.number().int().min(1).default(7),
    PLATFORM_IDLE_TIMEOUT_MINUTES: z.coerce.number().int().min(1).default(30),
    /**
     * Master key for field-level encryption of client portal credentials: 32 random bytes,
     * base64. No default, never committed. Per-tenant keys are derived from it with HKDF.
     * Generate: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
     */
    CREDENTIAL_MASTER_KEY: z
      .string()
      .min(1, 'CREDENTIAL_MASTER_KEY is required')
      .refine((value) => Buffer.from(value, 'base64').length === 32, {
        message: 'CREDENTIAL_MASTER_KEY must be 32 random bytes encoded as base64',
      }),
    /** Id of the derived key used to encrypt NEW values (stored per row, so keys can be rotated). */
    CREDENTIAL_KEY_ID: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,32}$/)
      .default('v1'),
    /** Folder for uploaded files (employee documents). Back it up; never serve it directly. */
    FILE_STORAGE_DIR: z.string().min(1).default('./storage'),
    /** Name of the httpOnly refresh-token cookie. */
    REFRESH_COOKIE_NAME: z
      .string()
      .regex(/^[A-Za-z0-9_-]+$/)
      .default('acrms_rt'),
    /** Cookie path: the refresh token is only sent to the auth endpoints. */
    REFRESH_COOKIE_PATH: z.string().startsWith('/').default('/api/v1/auth'),
    /**
     * Password policy for tenant AND platform users: `strict` (default, production) or `relaxed`
     * (TESTING ONLY: any 6+ characters). A loud warning is logged at startup while relaxed.
     */
    PASSWORD_POLICY: z.enum(['strict', 'relaxed']).default('strict'),
    /** Failed logins before the account is locked. */
    LOGIN_MAX_FAILURES: z.coerce.number().int().min(1).default(5),
    /** How long an account stays locked after too many failures. */
    LOGIN_LOCK_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
    /** Requests per THROTTLE_TTL_SECONDS and client IP: login, refresh, and everything else. */
    THROTTLE_TTL_SECONDS: z.coerce.number().int().min(1).default(60),
    /** Per IP, generous: many staff of one office share one public IP. */
    THROTTLE_LOGIN_LIMIT: z.coerce.number().int().min(1).default(60),
    /** Per account (Firm ID + email, lower case), tight: guessing one account's password. */
    THROTTLE_LOGIN_ACCOUNT_LIMIT: z.coerce.number().int().min(1).default(10),
    THROTTLE_REFRESH_LIMIT: z.coerce.number().int().min(1).default(30),
    THROTTLE_DEFAULT_LIMIT: z.coerce.number().int().min(1).default(300),
    /**
     * Reverse proxies in front of the app, so req.ip is the real client IP (rate limits, audit).
     * 0 = none (dev); 1 behind one Nginx. Never more than the real number of hops: a client could
     * then choose its own IP with a forged X-Forwarded-For.
     */
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  })
  .superRefine((env, ctx) => {
    if (env.PLATFORM_JWT_SECRET === env.JWT_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['PLATFORM_JWT_SECRET'],
        message: 'PLATFORM_JWT_SECRET must differ from JWT_SECRET',
      });
    }
    if (env.PLATFORM_REFRESH_TOKEN_DAYS > env.PLATFORM_SESSION_MAX_DAYS) {
      ctx.addIssue({
        code: 'custom',
        path: ['PLATFORM_REFRESH_TOKEN_DAYS'],
        message: 'PLATFORM_REFRESH_TOKEN_DAYS must not exceed PLATFORM_SESSION_MAX_DAYS',
      });
    }
  });

const UNIT_SECONDS = { s: 1, m: 60, h: 3600, d: 86400 } as const;

/** Converts a validated duration such as "15m" to seconds. */
export function durationToSeconds(value: string): number {
  const unit = value.slice(-1) as keyof typeof UNIT_SECONDS;
  return Number.parseInt(value.slice(0, -1), 10) * UNIT_SECONDS[unit];
}

export type Env = z.infer<typeof envSchema>;

/** Validates raw environment variables. Throws a readable error listing every problem. */
export function parseEnv(raw: NodeJS.ProcessEnv): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  return result.data;
}
