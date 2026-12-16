import { HttpErrorResponse, HttpInterceptorFn, HttpRequest } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, of, switchMap, throwError } from 'rxjs';
import { AppConfigService } from '../../../../../src/app/core/config/app-config.service';
import { PlatformAuthService } from './platform-auth.service';
import { PlatformSessionService } from './platform-session.service';

/** Endpoints that authenticate by credentials or cookie, not by access token. */
const CREDENTIAL_ENDPOINT = /\/auth\/(login|refresh|logout)(\?|$)/;

const withToken = (req: HttpRequest<unknown>, token: string) =>
  req.clone({ setHeaders: { Authorization: `Bearer ${token}` } });

/**
 * Attaches the in-memory platform access token; on 401 refreshes ONCE (shared) and retries; a
 * 403 PLATFORM_PASSWORD_CHANGE_REQUIRED sends the user to choose a password first.
 */
export const platformAuthInterceptor: HttpInterceptorFn = (req, next) => {
  const config = inject(AppConfigService);
  if (!config.isLoaded) return next(req);
  const isApi = req.url.startsWith(config.config.api.baseUrl);
  if (!isApi || CREDENTIAL_ENDPOINT.test(req.url) || req.headers.has('Authorization')) {
    return next(req);
  }
  const session = inject(PlatformSessionService);
  const auth = inject(PlatformAuthService);
  const router = inject(Router);
  const used = session.accessToken();
  if (!used) return next(req);

  return next(withToken(req, used)).pipe(
    catchError((error: unknown) => {
      if (!(error instanceof HttpErrorResponse)) return throwError(() => error);
      const code = (error.error as { code?: string } | null)?.code ?? '';
      if (error.status === 403 && code.endsWith('PASSWORD_CHANGE_REQUIRED')) {
        session.markPasswordChangeRequired();
        void router.navigateByUrl('/change-password');
        return throwError(() => error);
      }
      if (error.status !== 401) return throwError(() => error);
      const current = session.accessToken();
      const token$ = current && current !== used ? of(current) : auth.refreshAccessToken();
      // The retry is not retried again, so a persistent 401 cannot loop.
      return token$.pipe(switchMap((token) => next(withToken(req, token))));
    }),
  );
};
