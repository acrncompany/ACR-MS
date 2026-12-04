import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { RouterLink } from '@angular/router';
import { SessionService } from '../../../core/auth/session.service';
import { AppConfigService } from '../../../core/config/app-config.service';
import { toApiError } from '../../../core/http/api-error';
import { PageHeader } from '../../../shared/components/page-header/page-header';
import { formatDate } from '../../../shared/utils/date';
import { Client } from '../domain/client.models';
import { ClientRepository } from '../domain/client.repository';
import { ClientTypeIcon } from './client-type-icon';

/** Client master record: profile, directors and laws. */
@Component({
  selector: 'app-client-detail-page',
  imports: [ClientTypeIcon, MatButtonModule, MatCardModule, MatIconModule, PageHeader, RouterLink],
  template: `
    @if (client(); as c) {
      <app-page-header [title]="c.name" [badge]="c.clientCode">
        <a class="back-btn" mat-stroked-button routerLink="/masters/clients">
          <mat-icon>arrow_back</mat-icon> All clients
        </a>
        <a mat-stroked-button [routerLink]="['/print/clients', c.id]">
          <mat-icon>print</mat-icon> Print
        </a>
        @if (canEdit) {
          <a mat-stroked-button [routerLink]="['/masters/clients', c.id, 'edit']">
            <mat-icon>edit</mat-icon> Edit
          </a>
        }
        @if (canDeactivate) {
          <button mat-stroked-button type="button" (click)="toggleActive(c)">
            <mat-icon>{{ c.active ? 'block' : 'check_circle' }}</mat-icon>
            {{ c.active ? 'Deactivate' : 'Reactivate' }}
          </button>
        }
      </app-page-header>

      @if (!c.active) {
        <p class="banner" role="status">
          <mat-icon>block</mat-icon>
          This client is deactivated. It is not offered for new work sheets; old sheets are kept.
        </p>
      }

      <mat-card appearance="outlined" class="card">
        <h2 class="type-title">
          <app-client-type-icon [type]="c.clientType" />
          {{ c.clientType === 'individual' ? 'Individual client' : 'Corporate client' }}
        </h2>
        <dl class="facts">
          <div>
            <dt>Client code</dt>
            <dd>{{ c.clientCode }}</dd>
          </div>
          <div class="span-2">
            <dt>Name</dt>
            <dd>{{ c.name }}</dd>
          </div>
          @if (c.clientType === 'corporate') {
            <div>
              <dt>Organisation type</dt>
              <dd>{{ c.organisationTypeLabel || '—' }}</dd>
            </div>
            <div>
              <dt>CIN / FRN</dt>
              <dd>{{ c.cinFrn || '—' }}</dd>
            </div>
            <div>
              <dt>Date of incorporation / formation</dt>
              <dd>{{ date(c.incorporationDate) || '—' }}</dd>
            </div>
          } @else {
            <div>
              <dt>Date of birth</dt>
              <dd>{{ date(c.dateOfBirth) || '—' }}</dd>
            </div>
          }
          <div>
            <dt>PAN</dt>
            <dd>{{ c.pan }}</dd>
          </div>
          <div>
            <dt>Phone</dt>
            <dd>{{ c.phone || '—' }}</dd>
          </div>
          <div>
            <dt>Email</dt>
            <dd>{{ c.email || '—' }}</dd>
          </div>
          @if (c.clientType === 'corporate') {
            <div>
              <dt>GSTIN</dt>
              <dd>{{ c.gstin || '—' }}</dd>
            </div>
          }
        </dl>
      </mat-card>

      <mat-card appearance="outlined" class="card">
        <h2>Address</h2>
        <dl class="facts">
          <div>
            <dt>City</dt>
            <dd>{{ c.city || '—' }}</dd>
          </div>
          <div>
            <dt>District</dt>
            <dd>{{ c.district || '—' }}</dd>
          </div>
          <div>
            <dt>PIN</dt>
            <dd>{{ c.pinCode || '—' }}</dd>
          </div>
          <div>
            <dt>State</dt>
            <dd>{{ c.state || '—' }}</dd>
          </div>
          <div>
            <dt>Country</dt>
            <dd>{{ c.country || '—' }}</dd>
          </div>
          <div>
            <dt>Landmark</dt>
            <dd>{{ c.landmark || '—' }}</dd>
          </div>
        </dl>
      </mat-card>

      @if (c.clientType === 'corporate') {
        <mat-card appearance="outlined" class="card">
          <h2>Contact details</h2>
          <div class="table-wrap">
            <table class="plain">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Designation</th>
                  <th>Mobile</th>
                  <th>Email</th>
                </tr>
              </thead>
              <tbody>
                @for (d of c.directors; track d.id) {
                  <tr>
                    <td>{{ d.name }}</td>
                    <td>{{ d.designation || '—' }}</td>
                    <td>{{ d.mobile || '—' }}</td>
                    <td>{{ d.email || '—' }}</td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="4">None added.</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </mat-card>
      }

      <mat-card appearance="outlined" class="card">
        <h2>Applicable laws</h2>
        <div class="value">
          @for (law of c.lawKeys; track law) {
            <span class="chip">{{ law }}</span>
          } @empty {
            <span>None selected.</span>
          }
        </div>
        @if (c.recurring.length) {
          <dl class="facts">
            <div>
              <dt>Recurring work</dt>
              <dd>
                @for (rule of c.recurring; track rule.workTypeKey + rule.frequency) {
                  <span class="chip">{{ rule.workTypeKey }} · {{ rule.frequency }}</span>
                }
              </dd>
            </div>
          </dl>
        }
      </mat-card>
    } @else if (error(); as message) {
      <p class="banner" role="alert"><mat-icon>error</mat-icon> {{ message }}</p>
      <a class="back-btn" mat-stroked-button routerLink="/masters/clients">
        <mat-icon>arrow_back</mat-icon> All clients
      </a>
    } @else {
      <p class="loading" role="status">Loading…</p>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 0;
    }
    :host > app-page-header,
    :host > .banner {
      margin-bottom: 0.75rem;
    }
    /* Square sections that touch, like the create form (borders overlap by 1px). */
    .card {
      --mat-card-outlined-container-shape: 0;
      border-radius: 0;
      padding: 1rem 1.25rem;
    }
    .card + .card {
      margin-top: -1px;
    }
    .type-title {
      display: flex;
      align-items: center;
      gap: 0.4rem;
      color: var(--mat-sys-primary);
    }
    h2 {
      margin: 0 0 0.75rem;
      font: var(--mat-sys-title-medium);
    }
    .loading {
      margin: 0;
      padding: 0.6rem 0;
      color: var(--mat-sys-on-surface-variant);
    }
    .banner {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      margin: 0;
      padding: 0.6rem 1rem;
      border-radius: 12px;
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .facts {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 0.75rem 1rem;
      margin: 0;
    }
    .facts .span-2 {
      grid-column: span 2;
    }
    @media (max-width: 900px) {
      .facts {
        grid-template-columns: 1fr 1fr;
      }
    }
    @media (max-width: 600px) {
      .facts {
        grid-template-columns: 1fr;
      }
      .facts .span-2 {
        grid-column: auto;
      }
    }
    dt {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-label-medium);
    }
    dd {
      margin: 0;
      overflow-wrap: anywhere;
      font: var(--mat-sys-body-large);
      font-weight: 500;
    }
    .value {
      font: var(--mat-sys-body-large);
    }
    .table-wrap {
      overflow-x: auto;
    }
    .plain {
      width: 100%;
      border-collapse: collapse;
    }
    .plain th,
    .plain td {
      padding: 0.4rem 0.6rem;
      text-align: left;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      white-space: nowrap;
      font: var(--mat-sys-body-large);
    }
    .plain th {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-label-medium);
    }
    .chip {
      display: inline-block;
      margin: 0 0.35rem 0.25rem 0;
      padding: 0 0.6rem;
      border-radius: 999px;
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
      font: var(--mat-sys-label-medium);
      line-height: 1.6rem;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientDetailPage {
  readonly id = input.required<string>();

  private readonly repo = inject(ClientRepository);
  private readonly snackBar = inject(MatSnackBar);
  private readonly locale = inject(AppConfigService).config.locale.locale;
  private readonly session = inject(SessionService);

  protected readonly canEdit = this.session.can('clients.edit');
  protected readonly canDeactivate = this.session.can('clients.deactivate');
  protected readonly client = signal<Client | null>(null);
  protected readonly error = signal<string | null>(null);

  constructor() {
    // Reload when the route points at another client.
    effect(() => {
      this.id();
      untracked(() => this.reload());
    });
  }

  protected reload(): void {
    this.error.set(null);
    this.repo.get(this.id()).subscribe({
      next: (c) => this.client.set(c),
      // 404 (no such client, or outside your branches), 403 or a server error: say so.
      error: (e: unknown) => {
        this.client.set(null);
        this.error.set(toApiError(e).message);
      },
    });
  }

  protected date(iso: string): string {
    return formatDate(iso, this.locale);
  }

  protected toggleActive(client: Client): void {
    this.repo.setActive(client.id, !client.active).subscribe({
      next: () => {
        this.snackBar.open(client.active ? 'Client deactivated' : 'Client reactivated', 'OK', {
          duration: 2500,
        });
        this.reload();
      },
      error: (e: unknown) => this.snackBar.open(toApiError(e).message, 'OK', { duration: 6000 }),
    });
  }
}
