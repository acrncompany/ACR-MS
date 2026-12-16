import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { PlatformSessionService } from './platform-session.service';

/** Signed in, and the password is the user's own (else: choose one first). */
export const platformAuthGuard: CanActivateFn = () => {
  const session = inject(PlatformSessionService);
  const router = inject(Router);
  if (!session.isAuthenticated()) return router.createUrlTree(['/login']);
  return session.user()?.mustChangePassword ? router.createUrlTree(['/change-password']) : true;
};

/** Signed in, without the forced-change redirect (the change-password page itself). */
export const platformSignedInGuard: CanActivateFn = () =>
  inject(PlatformSessionService).isAuthenticated() ? true : inject(Router).createUrlTree(['/login']);

export const platformGuestGuard: CanActivateFn = () =>
  inject(PlatformSessionService).isAuthenticated() ? inject(Router).createUrlTree(['/']) : true;
