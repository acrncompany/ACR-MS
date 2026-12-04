import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

interface MasterTab {
  label: string;
  route: string;
}

/** Masters hub: a compact horizontal bar of master data sets; each item is a child route. */
@Component({
  selector: 'app-masters-page',
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  template: `
    <div class="bar">
      <nav class="tabs" aria-label="Masters">
        @for (tab of tabs; track tab.route) {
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
    /* Full-width band; the items sit on the left, room on the right for future masters. */
    .bar {
      flex: none;
      display: flex;
      align-items: center;
      box-sizing: border-box;
      width: 100%;
      gap: 1rem;
      padding: 0.35rem 0.5rem;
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
      padding-top: 0;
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
export class MastersPage {
  protected readonly tabs: MasterTab[] = [
    { label: 'Clients', route: 'clients' },
    { label: 'Works', route: 'works' },
    { label: 'Organisations', route: 'organisations' },
  ];
}
