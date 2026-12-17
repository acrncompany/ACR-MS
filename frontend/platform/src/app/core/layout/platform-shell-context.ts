import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import {
  ShellContext,
  ShellMenuAction,
  ShellNavGroup,
  ShellUser,
} from '../../../../../src/app/shared/components/app-shell/shell-context';
import { PlatformAuthService } from '../auth/platform-auth.service';
import { PlatformSessionService } from '../auth/platform-session.service';

/** The platform app's side of the shared shell. Every platform user is a super admin. */
@Injectable()
export class PlatformShellContext extends ShellContext {
  private readonly auth = inject(PlatformAuthService);
  private readonly session = inject(PlatformSessionService);
  private readonly router = inject(Router);

  readonly navGroups = signal<ShellNavGroup[]>([
    {
      section: 'Platform',
      items: [
        { label: 'Tenants', icon: 'apartment', route: '/tenants' },
        { label: 'Audit log', icon: 'history', route: '/audit' },
      ],
    },
  ]).asReadonly();

  readonly user = computed<ShellUser | null>(() => {
    const user = this.session.user();
    if (!user) return null;
    return {
      name: user.name,
      subtitle: 'Super admin',
      details: ['Super admin', user.email ?? user.username],
      chips: ['Super admin'],
    };
  });

  readonly menuActions = signal<ShellMenuAction[]>([
    {
      icon: 'lock_reset',
      label: 'Change password',
      run: () => void this.router.navigateByUrl('/change-password'),
    },
    {
      icon: 'logout',
      label: 'Sign out',
      run: () => this.auth.logout().subscribe({ error: () => undefined }),
    },
  ]).asReadonly();

  readonly homeUrl = signal<string | null>('/tenants').asReadonly();
}
