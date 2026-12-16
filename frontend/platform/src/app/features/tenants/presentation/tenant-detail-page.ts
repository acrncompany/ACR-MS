import { ChangeDetectionStrategy, Component, effect, inject, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { HubShell, HubTab } from '../../../../../../src/app/shared/components/hub-shell/hub-shell';
import { PageHeader } from '../../../../../../src/app/shared/components/page-header/page-header';
import { StatusChip } from '../../../../../../src/app/shared/components/status-chip/status-chip';
import { STATUS_LABEL } from '../domain/tenant.models';
import { TenantDetailStore } from './tenant-detail.store';

/** One tenant: title bar plus the Overview / Settings / Audit tabs. */
@Component({
  selector: 'app-tenant-detail-page',
  imports: [HubShell, MatButtonModule, MatIconModule, PageHeader, RouterLink, StatusChip],
  providers: [TenantDetailStore],
  template: `
    @if (store.error(); as message) {
      <p class="error" role="alert">{{ message }}</p>
    } @else {
      <app-page-header [title]="store.detail()?.name ?? 'Tenant'" [badge]="store.detail()?.firmCode ?? ''">
        <ng-container center>
          @if (store.detail(); as tenant) {
            <app-status-chip [status]="label(tenant.status)" />
          }
        </ng-container>
        <a class="back-btn" mat-stroked-button routerLink="/tenants">
          <mat-icon>arrow_back</mat-icon> Tenants
        </a>
      </app-page-header>
      <app-hub-shell label="Tenant" [tabs]="tabs()" />
    }
  `,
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
export class TenantDetailPage {
  readonly id = input.required<string>();
  protected readonly store = inject(TenantDetailStore);

  constructor() {
    effect(() => this.store.load(this.id()));
  }

  protected tabs(): HubTab[] {
    const base = `/tenants/${this.id()}`;
    return [
      { label: 'Overview', route: `${base}/overview` },
      { label: 'Settings', route: `${base}/settings` },
      { label: 'Audit', route: `${base}/audit` },
    ];
  }

  protected label(status: keyof typeof STATUS_LABEL): string {
    return STATUS_LABEL[status];
  }
}
