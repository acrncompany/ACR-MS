/** A platform (super admin) user. Every platform user is a super admin. */
export interface PlatformUser {
  id: string;
  name: string;
  email: string;
  mustChangePassword: boolean;
}

export interface PlatformSession {
  user: PlatformUser;
  accessToken: string;
}
