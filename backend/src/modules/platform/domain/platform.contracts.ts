import type { TenantTransaction } from '../../../core/database/prisma.service.js';

/** A verified platform access token. Built by the server, never read from a request body. */
export interface PlatformIdentity {
  userId: string;
  sessionId: string;
  /** Only change-password, me and logout are allowed while true. */
  mustChangePassword?: boolean;
}

export interface PlatformClient {
  ip: string | null;
  userAgent: string | null;
}

export interface PlatformAuthResult {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  refreshExpiresAt: Date;
}

/**
 * Platform username: lower case, 3-64 of a-z 0-9 . _ - (same as the DB CHECK). No "@", so a
 * sign-in value with "@" is always an email and one without is always a username.
 */
export const PLATFORM_USERNAME_PATTERN = /^[a-z0-9._-]{3,64}$/;

export interface PlatformUserEntity {
  id: string;
  name: string;
  username: string;
  email: string | null;
  passwordHash: string;
  isActive: boolean;
  mustChangePassword: boolean;
  failedLogins: number;
  lockedUntil: Date | null;
}

export abstract class PlatformUserRepository {
  /** Sign-in lookup: by email when `login` contains "@" (usernames never do), else by username. */
  abstract findByLogin(login: string): Promise<PlatformUserEntity | null>;
  abstract findById(id: string): Promise<PlatformUserEntity | null>;
  abstract recordFailure(
    id: string,
    maxFailures: number,
    lockUntil: Date,
  ): Promise<{ failedLogins: number; lockedNow: boolean }>;
  abstract recordSuccess(id: string, now: Date): Promise<void>;
  abstract setPassword(id: string, passwordHash: string, mustChange: boolean): Promise<void>;
  /** Creates a platform user with its audit row in one transaction. 409 on a used username/email. */
  abstract create(
    user: {
      name: string;
      username: string;
      email: string | null;
      passwordHash: string;
      createdBy: string | null;
    },
    audit: PlatformAuditEntry,
  ): Promise<{ id: string }>;
}

export interface PlatformSessionEntity {
  id: string;
  userId: string;
  expiresAt: Date;
  absoluteExpiresAt: Date;
  lastUsedAt: Date;
  revokedAt: Date | null;
  replacedById: string | null;
}

export interface NewPlatformSession {
  userId: string;
  /** SHA-256 of the refresh token. The token itself is never stored. */
  refreshTokenHash: string;
  userAgent: string | null;
  ip: string | null;
  expiresAt: Date;
  absoluteExpiresAt: Date;
  lastUsedAt: Date;
}

/** Same rotation design as the tenant sessions, on platform_sessions. */
export abstract class PlatformSessionRepository {
  abstract create(session: NewPlatformSession): Promise<PlatformSessionEntity>;
  abstract findByTokenHash(hash: string): Promise<PlatformSessionEntity | null>;
  /** Per-request check: session live and user active. */
  abstract findUsable(
    sessionId: string,
    userId: string,
    now: Date,
  ): Promise<{ mustChangePassword: boolean } | null>;
  /** Null when `previousId` was already revoked (a parallel refresh won = reuse). */
  abstract rotate(
    previousId: string,
    next: NewPlatformSession,
    now: Date,
  ): Promise<PlatformSessionEntity | null>;
  abstract revoke(sessionId: string, reason: string, now: Date): Promise<void>;
  abstract revokeChain(sessionId: string, reason: string, now: Date): Promise<number>;
  abstract revokeOthers(userId: string, keepId: string, reason: string, now: Date): Promise<number>;
}

export interface PlatformAuditEntry {
  /** Platform user; null for system actions (the bootstrap CLI, the seed) and unknown logins. */
  actorId: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  tenantId?: string | null;
  reason?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  /** NEVER secrets (passwords, tokens, invite links). */
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
}

export interface PlatformAuditRow {
  id: string;
  at: Date;
  action: string;
  actor: { id: string; name: string; username: string; email: string | null } | null;
  targetType: string;
  targetId: string | null;
  reason: string | null;
  ip: string | null;
  before: unknown;
  after: unknown;
}

/** platform_audit_logs is append-only. */
/** Filters of the platform-wide audit list (null = any). */
export interface PlatformAuditQuery {
  tenantId: string | null;
  actorId: string | null;
  action: string | null;
  page: number;
  pageSize: number;
}

/** A row of the platform-wide audit list: the tenant id is resolved to a label by the caller. */
export interface PlatformAuditListRow extends PlatformAuditRow {
  tenantId: string | null;
}

export abstract class PlatformAuditRepository {
  abstract record(entry: PlatformAuditEntry): Promise<void>;
  /** Inside a tenant-admin transaction: the row commits or rolls back with the change. */
  abstract recordIn(tx: TenantTransaction, entry: PlatformAuditEntry): Promise<void>;
  abstract listForTenant(
    tenantId: string,
    page: number,
    pageSize: number,
  ): Promise<{ rows: PlatformAuditRow[]; total: number }>;
  /** Every platform audit row, newest first, filtered and paged. */
  abstract list(
    query: PlatformAuditQuery,
  ): Promise<{ rows: PlatformAuditListRow[]; total: number }>;
  /** The distinct actions recorded so far (the action filter). */
  abstract actions(): Promise<string[]>;
  /** Every platform user that may appear as an actor (the admin filter), active or not. */
  abstract actors(): Promise<
    { id: string; name: string; username: string; email: string | null; isActive: boolean }[]
  >;
}

export abstract class PlatformTokenIssuer {
  abstract issue(identity: PlatformIdentity): Promise<string>;
  /** The identity in a valid, unexpired PLATFORM token, or null (tenant tokens included). */
  abstract verify(token: string): Promise<PlatformIdentity | null>;
}

export interface PlatformReferenceData {
  countries: { isoCode: string; name: string; currencyCode: string; defaultTimezone: string }[];
  currencies: { code: string; name: string; symbol: string }[];
  plans: { id: string; code: string; name: string; limits: unknown }[];
  modules: readonly string[];
  dateFormats: readonly string[];
  timeZones: string[];
}

export abstract class PlatformReferenceRepository {
  abstract load(): Promise<Omit<PlatformReferenceData, 'modules' | 'dateFormats' | 'timeZones'>>;
}
