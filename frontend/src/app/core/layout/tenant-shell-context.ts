import { Injectable, computed, inject } from '@angular/core';
import {
  ShellContext,
  ShellMenuAction,
  ShellNavGroup,
  ShellUser,
} from '../../shared/components/app-shell/shell-context';
import { homeRoute } from '../auth/auth.guard';
import { AuthService } from '../auth/auth.service';
import { SessionService } from '../auth/session.service';
import { NAV_ITEMS, canSeeNavItem } from './nav-items';

/** The tenant app's side of the shared shell: permission-filtered navigation and the user. */
@Injectable()
export class TenantShellContext extends ShellContext {
  private readonly auth = inject(AuthService);
  private readonly session = inject(SessionService);

  readonly navGroups = computed<ShellNavGroup[]>(() => {
    this.session.user(); // re-evaluate when the signed-in user changes
    const allowed = NAV_ITEMS.filter((item) => canSeeNavItem(item, (p) => this.session.can(p)));
    // Sections keep the order in which NAV_ITEMS first mentions them.
    const sections = [...new Set(allowed.map((item) => item.section))];
    return sections.map((section) => ({
      section,
      items: allowed.filter((item) => item.section === section),
    }));
  });

  readonly user = computed<ShellUser | null>(() => {
    const user = this.session.user();
    if (!user) return null;
    return {
      name: user.name,
      subtitle: `${user.role} · ${user.department}`,
      details: [user.role, `${user.department} · ${user.username}`],
      chips: [user.role, user.department],
    };
  });

  readonly menuActions = computed<ShellMenuAction[]>(() => [
    {
      icon: 'logout',
      label: 'Sign out',
      run: () => this.auth.logout().subscribe({ error: () => undefined }),
    },
    {
      icon: 'devices',
      label: 'Sign out of all devices',
      run: () => this.auth.logoutAll().subscribe({ error: () => undefined }),
    },
  ]);

  readonly homeUrl = computed(() => {
    this.session.user();
    return homeRoute(this.session);
  });
}
