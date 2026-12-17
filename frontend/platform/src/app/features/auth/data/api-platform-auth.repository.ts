import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of, switchMap } from 'rxjs';
import { AppConfigService } from '../../../../../../src/app/core/config/app-config.service';
import { PlatformSession, PlatformUser } from '../domain/platform-auth.models';
import { PlatformAuthRepository } from '../domain/platform-auth.repository';

/** The custom header the cookie endpoints require (CSRF), on top of SameSite=Strict. */
const CSRF = new HttpHeaders({ 'X-Requested-With': 'acr-ms' });

@Injectable()
export class ApiPlatformAuthRepository extends PlatformAuthRepository {
  private readonly http = inject(HttpClient);
  private readonly base = `${inject(AppConfigService).config.api.baseUrl}/auth`;

  login(login: string, password: string): Observable<PlatformSession> {
    return this.http
      .post<{ accessToken: string; user: PlatformUser }>(`${this.base}/login`, {
        username: login,
        password,
      })
      .pipe(map(({ accessToken, user }) => ({ accessToken, user })));
  }

  refresh(): Observable<string> {
    return this.http
      .post<{ accessToken: string }>(`${this.base}/refresh`, {}, { headers: CSRF })
      .pipe(map((r) => r.accessToken));
  }

  restore(): Observable<PlatformSession | null> {
    return this.refresh().pipe(
      switchMap((accessToken) =>
        this.me(accessToken).pipe(map((user) => ({ accessToken, user }))),
      ),
      catchError(() => of(null)),
    );
  }

  me(token?: string): Observable<PlatformUser> {
    const headers = token ? new HttpHeaders({ Authorization: `Bearer ${token}` }) : undefined;
    return this.http.get<PlatformUser>(`${this.base}/me`, { headers });
  }

  changePassword(currentPassword: string, newPassword: string): Observable<void> {
    return this.http.post<void>(`${this.base}/change-password`, { currentPassword, newPassword });
  }

  logout(): Observable<void> {
    return this.http.post<void>(`${this.base}/logout`, {}, { headers: CSRF });
  }
}
