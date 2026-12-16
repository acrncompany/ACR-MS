import { ActiveUser, LoginFailureResult, UserEntity, UserSummary } from './user.entity.js';

export abstract class UserRepository {
  /** Looks up a non-deleted user by (lower-case) username within the current tenant. */
  abstract findByUsername(username: string): Promise<UserEntity | null>;
  abstract findById(id: string): Promise<UserEntity | null>;
  /**
   * Counts one failed attempt atomically. An expired lock starts a fresh count. Reaching
   * `maxFailures` locks the account until `lockUntil`.
   */
  abstract recordLoginFailure(
    userId: string,
    now: Date,
    maxFailures: number,
    lockUntil: Date,
  ): Promise<LoginFailureResult>;
  /** Sets a new password hash and the must-change flag (temporary password = true). */
  abstract setPassword(userId: string, passwordHash: string, mustChange: boolean): Promise<void>;
  /** Active, non-deleted staff, for dropdowns (names and codes only). */
  abstract listActive(): Promise<ActiveUser[]>;
  /** Which of `ids` are active, non-deleted users of this tenant. */
  abstract findActiveIds(ids: string[]): Promise<string[]>;
  /** The user and everyone who reports to them, directly or indirectly (reporting lines). */
  abstract subtreeIds(userId: string): Promise<string[]>;
  /** Name and position of each of `ids` (deleted and inactive users included, for history). */
  abstract summaries(ids: string[]): Promise<UserSummary[]>;
  /** Active, non-deleted users whose position has one of `positionCodes`. */
  abstract listActiveInPositions(positionCodes: string[]): Promise<UserSummary[]>;
  /** Clears the failure counter and lock, and stamps lastLoginAt. */
  abstract recordLoginSuccess(userId: string, now: Date): Promise<void>;
}
