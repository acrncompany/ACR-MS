export interface UserEntity {
  id: string;
  tenantId: string;
  /** Sign-in name, lower case. */
  username: string;
  /** Optional contact address; never used to sign in. */
  email: string | null;
  name: string;
  /** The linked People person's code (ACR-0001, employee or article), or null without a link. */
  employeeCode: string | null;
  /** null until the user sets a password (tenant owner before accepting the invite). */
  passwordHash: string | null;
  mustChangePassword: boolean;
  status: 'ACTIVE' | 'DISABLED';
  positionId: string | null;
  failedLoginCount: number;
  lockedUntil: Date | null;
}

/** Outcome of recording a failed password attempt. */
export interface LoginFailureResult {
  failedLoginCount: number;
  /** True when this very failure locked the account. */
  lockedNow: boolean;
  lockedUntil: Date | null;
}

/** Name and position of a user, for stamps, history and assignment lists. */
export interface UserSummary {
  id: string;
  name: string;
  positionName: string | null;
  positionCode: string | null;
  active: boolean;
}

/** A person who can be picked in a dropdown (assignment, client team, manager). */
export interface ActiveUser {
  id: string;
  name: string;
  username: string;
  /** The linked People person's code (employee or article), when there is one. */
  employeeCode: string | null;
  positionId: string | null;
}
