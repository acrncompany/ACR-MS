import { Observable } from 'rxjs';
import { PlatformSession, PlatformUser } from './platform-auth.models';

/** Platform sign-in API. The refresh token lives only in the httpOnly platform cookie. */
export abstract class PlatformAuthRepository {
  /** `login` = the username or the email (one field). */
  abstract login(login: string, password: string): Observable<PlatformSession>;
  /** New access token from the refresh cookie (CSRF header). Fails when the session ended. */
  abstract refresh(): Observable<string>;
  /** App start: a session from the refresh cookie, or null. Never fails. */
  abstract restore(): Observable<PlatformSession | null>;
  abstract me(token?: string): Observable<PlatformUser>;
  abstract changePassword(currentPassword: string, newPassword: string): Observable<void>;
  abstract logout(): Observable<void>;
}
