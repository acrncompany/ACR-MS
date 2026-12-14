import { CdkScrollable } from '@angular/cdk/scrolling';
import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';

export interface HubTab {
  label: string;
  route: string;
  /** Match the route exactly (a tab whose route is a prefix of another tab's). */
  exact?: boolean;
  /** Route prefixes (create, detail pages) that keep this tab highlighted. */
  alsoUnder?: string[];
}

/**
 * The ONE horizontal tab bar for every hub page (Masters, People, Administration): the bar, its
 * underline and the content area under it. Change the look here and every hub follows.
 */
@Component({
  selector: 'app-hub-shell',
  imports: [CdkScrollable, RouterLink, RouterLinkActive, RouterOutlet],
  template: `
    <div class="bar">
      <nav class="tabs" [attr.aria-label]="label()">
        @for (tab of tabs(); track tab.route) {
          <a
            class="item"
            [routerLink]="tab.route"
            routerLinkActive="active"
            [routerLinkActiveOptions]="{ exact: !!tab.exact }"
            [class.active]="isAlsoUnder(tab)"
            >{{ tab.label }}</a
          >
        }
      </nav>
    </div>
    <!-- cdkScrollable: open dropdowns follow their field when this area scrolls. -->
    <div class="content" cdkScrollable><router-outlet /></div>
  `,
  styleUrl: './hub-shell.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HubShell {
  readonly tabs = input.required<HubTab[]>();
  readonly label = input('');

  private readonly router = inject(Router);
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map(() => this.currentPath()),
    ),
    { initialValue: this.currentPath() },
  );

  protected isAlsoUnder(tab: HubTab): boolean {
    const url = this.url();
    return (tab.alsoUnder ?? []).some((p) => url === p || url.startsWith(`${p}/`));
  }

  private currentPath(): string {
    return this.router.url.split(/[?#]/)[0];
  }
}
