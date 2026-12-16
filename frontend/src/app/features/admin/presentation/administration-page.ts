import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { HubShell } from '../../../shared/components/hub-shell/hub-shell';
import { SessionService } from '../../../core/auth/session.service';
import { PASSWORD_MANAGER_PERMISSIONS } from '../domain/password-manager';

interface AdminTab {
  label: string;
  route: string;
  /** Permission needed to see the tab (UX only; the backend enforces it). */
  permission: string | string[];
}

/** Administration hub: a horizontal bar of admin areas; each item is a child route. */
@Component({
  selector: 'app-administration-page',
  imports: [HubShell],
  template: `<app-hub-shell label="Administration" [tabs]="tabs()" />`,
  styles: `
    :host {
      display: flex;
      flex: 1 1 0;
      flex-direction: column;
      min-height: 0;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdministrationPage {
  private readonly session = inject(SessionService);

  protected readonly tabs = computed<AdminTab[]>(() => {
    this.session.user();
    return ALL_TABS.filter((t) => [t.permission].flat().some((p) => this.session.can(p)));
  });
}

export const ALL_TABS: AdminTab[] = [
  { label: 'Users', route: 'users', permission: 'users.view' },
  { label: 'Roles & permissions', route: 'roles', permission: 'roles.view' },
  { label: 'Organization', route: 'organization', permission: 'organization.view' },
  {
    label: 'Password Manager',
    route: 'passwords',
    permission: PASSWORD_MANAGER_PERMISSIONS,
  },
];
