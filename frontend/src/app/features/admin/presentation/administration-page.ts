import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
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
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  template: `
    <div class="bar">
      <nav class="tabs" aria-label="Administration">
        @for (tab of tabs(); track tab.route) {
          <a class="item" [routerLink]="tab.route" routerLinkActive="active">{{ tab.label }}</a>
        }
      </nav>
    </div>
    <div class="content"><router-outlet /></div>
  `,
  styles: `
    :host {
      display: flex;
      flex: 1 1 0;
      flex-direction: column;
      min-height: 0;
      margin-top: -0.25rem;
    }
    .bar {
      flex: none;
      display: flex;
      align-items: center;
      box-sizing: border-box;
      width: 100%;
      gap: 1rem;
      padding: 0.35rem 0.5rem 0;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      max-width: 100%;
      overflow-x: auto;
    }
    .tabs {
      display: flex;
      gap: 0.25rem;
    }
    .item {
      padding: 0.4rem 1rem;
      border-bottom: 2px solid transparent;
      border-radius: 0;
      white-space: nowrap;
      text-decoration: none;
      color: var(--mat-sys-on-secondary-container);
      font: var(--mat-sys-label-large);
      transition:
        background-color 120ms ease,
        border-color 120ms ease;
    }
    .item:hover {
      background: var(--mat-sys-surface-container);
      border-bottom-color: var(--mat-sys-primary);
    }
    .item:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 1px;
    }
    .item.active {
      background: var(--mat-sys-surface-container);
      border-bottom-color: var(--mat-sys-primary);
    }
    .content {
      display: flex;
      flex: 1 1 0;
      flex-direction: column;
      min-height: 0;
      padding-top: 0.5rem;
      overflow-y: auto;
    }
    .content > router-outlet + *:has(app-data-page) {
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
