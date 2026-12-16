import { CdkScrollable } from '@angular/cdk/scrolling';
import { BreakpointObserver } from '@angular/cdk/layout';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDividerModule } from '@angular/material/divider';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { AppConfigService } from '../../../core/config/app-config.service';
import { ThemeService } from '../../../core/theme/theme.service';
import { BodyLoader } from '../body-loader/body-loader';
import { ShellContext, ShellNavItem } from './shell-context';

/**
 * The ONE application frame (sidebar, top bar, user menu, welcome banner, footer) of every app:
 * the tenant app and the platform app provide a `ShellContext`; the look lives only here.
 */
@Component({
  selector: 'app-shell',
  imports: [
    CdkScrollable,
    BodyLoader,
    RouterOutlet,
    RouterLink,
    MatButtonModule,
    MatDividerModule,
    MatIconModule,
    MatMenuModule,
    MatSidenavModule,
    MatToolbarModule,
    MatTooltipModule,
  ],
  templateUrl: './app-shell.html',
  styleUrl: './app-shell.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppShell {
  private readonly router = inject(Router);
  private readonly context = inject(ShellContext);
  protected readonly theme = inject(ThemeService);
  protected readonly branding = inject(AppConfigService).config.branding;
  protected readonly user = this.context.user;
  protected readonly navGroups = this.context.navGroups;
  protected readonly menuActions = this.context.menuActions;
  protected readonly collapsed = signal(false);

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects.split('?')[0]),
    ),
    { initialValue: this.router.url.split('?')[0] },
  );
  /** A sidebar item is active on its own page and on every page below its path. */
  protected isActive(item: ShellNavItem): boolean {
    const url = this.url();
    const base = item.activePrefix ?? item.route;
    return url === base || url.startsWith(base + '/');
  }

  /** The welcome banner shows on the landing page. */
  protected readonly showWelcome = computed(() => this.url() === this.context.homeUrl());
  protected readonly greeting = computed(() => {
    const hour = new Date().getHours();
    return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  });
  protected readonly today = new Intl.DateTimeFormat(
    inject(AppConfigService).config.locale.locale,
    { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' },
  ).format(new Date());
  protected readonly year = new Date().getFullYear();
  protected readonly drawerOpen = signal(false);

  protected readonly isMobile = toSignal(
    inject(BreakpointObserver)
      .observe('(max-width: 900px)')
      .pipe(map((state) => state.matches)),
    { initialValue: false },
  );
  /** The rail is only collapsed on desktop; the mobile drawer is always full width. */
  protected readonly rail = computed(() => this.collapsed() && !this.isMobile());
  protected readonly initial = computed(() => this.user()?.name.charAt(0).toUpperCase() ?? '?');

  protected toggleSidebar(): void {
    if (this.isMobile()) {
      this.drawerOpen.update((v) => !v);
    } else {
      this.collapsed.update((v) => !v);
    }
  }
}
