/** A platform (super admin) user. Every platform user is a super admin. */
export interface PlatformUser {
  id: string;
  name: string;
  /** Sign-in name (the email, when set, works too). */
  username: string;
  email: string | null;
  mustChangePassword: boolean;
}

export interface PlatformSession {
  user: PlatformUser;
  accessToken: string;
}
