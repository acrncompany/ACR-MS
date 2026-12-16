import { Observable } from 'rxjs';
import { Session } from '../../../core/auth/session.service';
import { InviteSummary, LoginCredentials } from './auth.models';

/**
 * Contract for authentication. ONE sign-in page for every firm: the Firm ID on the form names
 * the company at sign-in; afterwards the backend takes the tenant only from the session.
 */
export abstract class AuthRepository {
  /** Signs in and returns the session (access token plus the signed-in user's profile). */
  abstract login(credentials: LoginCredentials): Observable<Session>;
  /** Exchanges the refresh cookie for a new access token. Errors when it is missing or invalid. */
  abstract refresh(): Observable<string>;
  /** Silent sign-in at app start: refresh, then load the profile. Emits null when signed out. */
  abstract restore(): Observable<Session | null>;
  /** Ends the current session. */
  abstract logout(): Observable<void>;
  /** Ends every session of the user, on all devices. */
  abstract logoutAll(): Observable<void>;
  /** The user chooses their own password (required after an admin set a temporary one). */
  /** Re-authentication only: succeeds when the password is the signed-in user's, changes nothing. */
  abstract verifyPassword(password: string): Observable<void>;
  abstract changePassword(currentPassword: string, newPassword: string): Observable<void>;
  /** Public: who the one-time owner invite is for. Errors when it is invalid or expired. */
  abstract inspectInvite(token: string): Observable<InviteSummary>;
  /** Public: the tenant owner sets a password with the invite (single use). */
  abstract acceptInvite(token: string, password: string): Observable<void>;
}
