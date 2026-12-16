/** Who an owner invite (from the platform app) is for. */
export interface InviteSummary {
  /** Contact only (may be absent); never used to sign in. */
  email: string | null;
  name: string;
  tenantName: string;
  /** The Firm ID to type on the sign-in form. */
  firmCode: string;
  /** The username to sign in with. */
  username: string;
  expiresAt: string;
}

/**
 * ONE sign-in page for every firm: the Firm ID picks the company, then username and password.
 * Both names are case-insensitive. Email is never used to sign in.
 */
export interface LoginCredentials {
  firmCode: string;
  username: string;
  password: string;
}
