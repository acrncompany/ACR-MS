import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { AppConfigService } from '../../../../../../src/app/core/config/app-config.service';
import { toApiError } from '../../../../../../src/app/core/http/api-error';
import { formatDate, formatDateTime } from '../../../../../../src/app/shared/utils/date';
import { STATUS_LABEL, TenantDetail, TenantStatusAction } from '../domain/tenant.models';
import { TenantsRepository } from '../domain/tenants.repository';
import { InviteLinkDialog } from './invite-link-dialog';
import { StatusReasonDialog, StatusReasonData } from './status-reason-dialog';
import { TenantDetailStore } from './tenant-detail.store';

interface Fact {
  label: string;
  value: string;
  wide?: boolean;
}

/** Status (with suspend / reactivate / cancel), owner and invite, and the main facts. */
@Component({
  selector: 'app-tenant-overview-page',
  imports: [
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
  ],
  template: `
    @if (store.detail(); as tenant) {
      @if (message(); as text) {
        <p class="hint" role="status">{{ text }}</p>
      }
      @if (error(); as text) {
        <div class="problems" role="alert">{{ text }}</div>
      }
      <div class="form">
        <mat-card appearance="outlined" class="card">
          <h2>Status</h2>
          <div class="grid">
            @for (fact of statusFacts(); track fact.label) {
              <mat-form-field appearance="outline" [class.span-2]="fact.wide">
                <mat-label>{{ fact.label }}</mat-label>
                <input matInput readonly tabindex="-1" [value]="fact.value" />
              </mat-form-field>
            }
          </div>
          <div class="actions-row">
            @if (tenant.status === 'ACTIVE' || tenant.status === 'TRIAL') {
              <button mat-stroked-button type="button" (click)="change('suspend')">
                <mat-icon>pause_circle</mat-icon> Suspend
              </button>
            }
            @if (tenant.status !== 'ACTIVE') {
              <button mat-flat-button type="button" (click)="change('reactivate')">
                <mat-icon>play_circle</mat-icon> Reactivate
              </button>
            }
            @if (tenant.status !== 'CANCELLED') {
              <button mat-stroked-button type="button" (click)="change('cancel')">
                <mat-icon>block</mat-icon> Cancel subscription
              </button>
            }
          </div>
        </mat-card>

        <mat-card appearance="outlined" class="card">
          <h2>Owner</h2>
          <div class="grid">
            @for (fact of ownerFacts(); track fact.label) {
              <mat-form-field appearance="outline" [class.span-2]="fact.wide">
                <mat-label>{{ fact.label }}</mat-label>
                <input matInput readonly tabindex="-1" [value]="fact.value" />
              </mat-form-field>
            }
          </div>
          @if (tenant.owner && !tenant.owner.hasPassword) {
            <div class="actions-row">
              <button mat-stroked-button type="button" (click)="resend(tenant)">
                <mat-icon>forward_to_inbox</mat-icon> New invite link
              </button>
            </div>
          }
        </mat-card>

        <mat-card appearance="outlined" class="card">
          <h2>Company</h2>
          <div class="grid">
            @for (fact of companyFacts(); track fact.label) {
              <mat-form-field appearance="outline" [class.span-2]="fact.wide">
                <mat-label>{{ fact.label }}</mat-label>
                <input matInput readonly tabindex="-1" [value]="fact.value" />
              </mat-form-field>
            }
          </div>
        </mat-card>
      </div>
    }
  `,
  styles: `
    .actions-row {
      display: flex;
      gap: 0.5rem;
      margin-top: 1rem;
    }
  `,
  host: { class: 'form-page' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TenantOverviewPage {
  protected readonly store = inject(TenantDetailStore);
  private readonly repo = inject(TenantsRepository);
  private readonly dialog = inject(MatDialog);
  private readonly locale = inject(AppConfigService).config.locale.locale;
  protected readonly message = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);

  protected readonly statusFacts = computed<Fact[]>(() => {
    const t = this.store.detail();
    if (!t) return [];
    return [
      { label: 'Status', value: STATUS_LABEL[t.status] },
      { label: 'Trial ends', value: t.trialEndsAt ? formatDate(t.trialEndsAt, this.locale) : '—' },
      { label: 'Plan', value: t.plan?.name ?? 'No plan' },
      { label: 'Users', value: String(t.counts.users) },
      { label: 'Branches', value: String(t.counts.branches) },
      { label: 'Created', value: formatDateTime(t.createdAt, this.locale) },
    ];
  });

  protected readonly ownerFacts = computed<Fact[]>(() => {
    const t = this.store.detail();
    if (!t?.owner) return [{ label: 'Owner', value: 'None' }];
    const invite = t.latestInvite;
    return [
      { label: 'Name', value: t.owner.name },
      { label: 'Username', value: t.owner.username },
      { label: 'Email', value: t.owner.email ?? '—' },
      { label: 'Password', value: t.owner.hasPassword ? 'Set (invite accepted)' : 'Not set yet' },
      { label: 'Latest invite', value: invite ? this.inviteState(invite, t) : 'None', wide: true },
    ];
  });

  protected readonly companyFacts = computed<Fact[]>(() => {
    const t = this.store.detail();
    if (!t) return [];
    const address = [t.addressLine1, t.addressLine2, t.city, t.state, t.postalCode]
      .filter(Boolean)
      .join(', ');
    return [
      { label: 'Firm ID', value: t.firmCode },
      { label: 'Legal name', value: t.legalName, wide: true },
      { label: 'Country / currency', value: `${t.countryCode} · ${t.currencyCode}` },
      { label: 'Time zone', value: t.timeZone },
      { label: 'People code prefix', value: t.employeeCodePrefix },
      { label: 'Address', value: address || '—', wide: true },
      { label: 'Modules', value: t.enabledModules.join(', '), wide: true },
    ];
  });

  private inviteState(invite: NonNullable<TenantDetail['latestInvite']>, t: TenantDetail): string {
    if (invite.usedAt) return `Accepted ${formatDateTime(invite.usedAt, this.locale)}`;
    if (invite.revokedAt) return `Revoked ${formatDateTime(invite.revokedAt, this.locale)}`;
    const expired = Date.parse(invite.expiresAt) < Date.now();
    const when = formatDateTime(invite.expiresAt, this.locale);
    return t.owner?.hasPassword ? 'Not needed' : expired ? `Expired ${when}` : `Open until ${when}`;
  }

  protected change(action: TenantStatusAction): void {
    const tenant = this.store.detail();
    if (!tenant) return;
    this.dialog
      .open<StatusReasonDialog, StatusReasonData, string>(StatusReasonDialog, {
        data: { action, tenantName: tenant.name },
        width: '32rem',
      })
      .afterClosed()
      .subscribe((reason) => {
        if (!reason) return;
        this.error.set(null);
        this.repo.setStatus(tenant.id, action, reason).subscribe({
          next: (change) => {
            this.message.set(
              `${STATUS_LABEL[change.from]} → ${STATUS_LABEL[change.to]}` +
                (change.revokedSessions ? `; ${change.revokedSessions} session(s) ended.` : '.'),
            );
            this.store.reload();
          },
          error: (e: unknown) => this.error.set(toApiError(e).message),
        });
      });
  }

  protected resend(tenant: TenantDetail): void {
    this.error.set(null);
    this.repo.resendInvite(tenant.id).subscribe({
      next: (invite) => {
        this.dialog.open(InviteLinkDialog, {
          data: { invite, ownerLabel: tenant.owner?.username ?? 'the owner' },
          width: '40rem',
        });
        this.store.reload();
      },
      error: (e: unknown) => this.error.set(toApiError(e).message),
    });
  }
}
