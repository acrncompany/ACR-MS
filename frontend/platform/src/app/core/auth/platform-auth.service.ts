import { Injectable, OnDestroy, inject } from '@angular/core';
import { Router } from '@angular/router';
import {
  Observable,
  catchError,
  finalize,
  firstValueFrom,
  map,
  shareReplay,
  tap,
  throwError,
} from 'rxjs';
import { PlatformAuthRepository } from '../../features/auth/domain/platform-auth.repository';
import { PlatformSessionService } from './platform-session.service';

type TabMessage = { type: 'token'; token: string } | { type: 'signed-out' };

/**
 * Platform sign in/out, silent restore at start and the ONE shared token refresh used by the
 * interceptor (parallel 401s wait for the same refresh; other tabs hear about it).
 */
@Injectable({ providedIn: 'root' })
export class PlatformAuthService implements OnDestroy {
  private readonly repo = inject(PlatformAuthRepository);
  private readonly session = inject(PlatformSessionService);
  private readonly router = inject(Router);
  private inflight: Observable<string> | null = null;
  private readonly channel =
    typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('acr-ms-platform-auth');

  constructor() {
    if (this.channel) {
      this.channel.onmessage = (event: MessageEvent<TabMessage>) => {
        const message = event.data;
        if (message.type === 'token' && this.session.isAuthenticated()) {
          this.session.setAccessToken(message.token);
        } else if (message.type === 'signed-out' && this.session.isAuthenticated()) {
          this.endLocalSession();
        }
      };
    }
  }

  ngOnDestroy(): void {
    this.channel?.close();
  }

  async restore(): Promise<void> {
    const session = await firstValueFrom(this.repo.restore());
    if (session) this.session.start(session);
  }

  login(login: string, password: string): Observable<void> {
    return this.repo.login(login, password).pipe(
      tap((session) => this.session.start(session)),
      map(() => undefined),
    );
  }

  changePassword(currentPassword: string, newPassword: string): Observable<void> {
    return this.repo
      .changePassword(currentPassword, newPassword)
      .pipe(tap(() => this.session.markPasswordChanged()));
  }

  logout(): Observable<void> {
    return this.repo.logout().pipe(
      finalize(() => {
        this.channel?.postMessage({ type: 'signed-out' } satisfies TabMessage);
        this.endLocalSession();
      }),
    );
  }

  refreshAccessToken(): Observable<string> {
    this.inflight ??= this.repo.refresh().pipe(
      tap((token) => {
        this.session.setAccessToken(token);
        this.channel?.postMessage({ type: 'token', token } satisfies TabMessage);
      }),
      catchError((error: unknown) => {
        this.endLocalSession();
        return throwError(() => error);
      }),
      finalize(() => (this.inflight = null)),
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    return this.inflight;
  }

  private endLocalSession(): void {
    this.session.end();
    void this.router.navigateByUrl('/login');
  }
}
