import { Injectable, computed, signal } from '@angular/core';
import {
  PlatformSession,
  PlatformUser,
} from '../../features/auth/domain/platform-auth.models';

/**
 * The signed-in platform user and access token, IN MEMORY ONLY (never localStorage or
 * sessionStorage). A reload restores the session from the httpOnly platform refresh cookie.
 */
@Injectable({ providedIn: 'root' })
export class PlatformSessionService {
  private readonly token = signal<string | null>(null);
  private readonly profile = signal<PlatformUser | null>(null);

  readonly user = this.profile.asReadonly();
  readonly accessToken = this.token.asReadonly();
  readonly isAuthenticated = computed(() => this.profile() !== null);

  start(session: PlatformSession): void {
    this.token.set(session.accessToken);
    this.profile.set(session.user);
  }

  setAccessToken(token: string): void {
    this.token.set(token);
  }

  markPasswordChanged(): void {
    const user = this.profile();
    if (user) this.profile.set({ ...user, mustChangePassword: false });
  }

  markPasswordChangeRequired(): void {
    const user = this.profile();
    if (user) this.profile.set({ ...user, mustChangePassword: true });
  }

  end(): void {
    this.token.set(null);
    this.profile.set(null);
  }
}
