import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatInputModule } from '@angular/material/input';
import { ColDef } from 'ag-grid-community';
import { AuthService } from '../../../core/auth/auth.service';
import { SessionService } from '../../../core/auth/session.service';
import { toApiError } from '../../../core/http/api-error';
import { iconActionsColumn, statusColumn, textColumn } from '../../../shared/ag-grid';
import { DataPage } from '../../../shared/components/data-page/data-page';
import { Client } from '../../clients/domain/client.models';
import { ClientRepository } from '../../clients/domain/client.repository';
import { CredentialsCard } from '../../clients/presentation/credentials-card';
import { PasswordPromptDialog } from '../../clients/presentation/password-prompt-dialog';
import { StaffMember } from '../domain/admin.models';
import { StaffRepository } from '../domain/staff.repository';
import { TemporaryPasswordDialog } from './admin-dialogs';

interface StaffRow {
  user: StaffMember;
  employeeCode: string;
  name: string;
  email: string;
  position: string;
  status: 'Active' | 'Inactive';
}

/**
 * Password Manager (Administration). Two areas, each shown only with its permission:
 *  - Staff passwords: issue a new temporary password to someone the admin manages. The admin
 *    re-enters their own password; the server generates the password, shows it once, ends the
 *    person's sessions and forces a change at next sign-in.
 *  - Client portal credentials: the existing masked / reveal-with-password card, per client.
 * The backend enforces every permission and the hierarchy; this page only mirrors it.
 */
@Component({
  selector: 'app-password-manager-page',
  imports: [
    DataPage,
    CredentialsCard,
    MatAutocompleteModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    NgTemplateOutlet,
    ReactiveFormsModule,
  ],
  template: `
    @if (!unlocked()) {
      <section class="lock" aria-labelledby="pm-lock-title">
        <mat-icon class="lock__icon">lock</mat-icon>
        <h2 id="pm-lock-title">Password Manager is locked</h2>
        <p class="hint">Enter your login password to open it.</p>
        <form class="lock__form" [formGroup]="unlockForm" (ngSubmit)="unlock()">
          <mat-form-field appearance="outline" class="lock__field">
            <mat-label>Your login password</mat-label>
            <input
              matInput
              type="password"
              formControlName="password"
              autocomplete="current-password"
              cdkFocusInitial
            />
            @if (unlockError()) {
              <mat-error>{{ unlockError() }}</mat-error>
            }
          </mat-form-field>
          <button mat-flat-button type="submit" [disabled]="unlocking()">
            <mat-icon>lock_open</mat-icon>
            Unlock
          </button>
        </form>
      </section>
    } @else {
      <ng-template #lockBtn>
        <button
          mat-flat-button
          type="button"
          class="lock-btn"
          (click)="lock()"
          aria-label="Lock Password Manager"
        >
          <mat-icon>lock</mat-icon>
          Lock
        </button>
      </ng-template>
      <ng-template #clientPicker>
        <mat-form-field appearance="outline" class="picker" subscriptSizing="dynamic">
          <mat-label>Client</mat-label>
          <mat-icon matPrefix aria-hidden="true">search</mat-icon>
          <input
            matInput
            type="text"
            placeholder="Search by code or name"
            autocomplete="off"
            [value]="clientText()"
            [matAutocomplete]="clientAuto"
            (input)="onClientInput($any($event.target).value)"
          />
          @if (clientText()) {
            <button
              matIconSuffix
              mat-icon-button
              type="button"
              aria-label="Clear client"
              (click)="clearClient()"
            >
              <mat-icon>close</mat-icon>
            </button>
          }
          <mat-autocomplete
            #clientAuto="matAutocomplete"
            [displayWith]="clientLabel"
            (optionSelected)="pickClient($event.option.value)"
          >
            @for (c of filteredClients(); track c.id) {
              <mat-option [value]="c.id">{{ c.clientCode }} · {{ c.name }}</mat-option>
            } @empty {
              <mat-option disabled>No matching client</mat-option>
            }
          </mat-autocomplete>
          @if (clientsError()) {
            <mat-error>{{ clientsError() }}</mat-error>
          }
        </mat-form-field>
      </ng-template>
      <ng-template #backTitle>
        <button class="back-btn" mat-button type="button" (click)="section.set(null)">
          <mat-icon>arrow_back</mat-icon>
          Back
        </button>
        @if (section() === 'staff') {
          <span class="toolbar__title">People passwords</span>
        }
      </ng-template>
      @if (section() !== 'staff') {
        <div class="toolbar">
          @if (section()) {
            <ng-container [ngTemplateOutlet]="backTitle" />
          }
          <span class="toolbar__spacer"></span>
          @if (section() === 'clients') {
            <ng-container [ngTemplateOutlet]="clientPicker" />
            <span class="toolbar__spacer"></span>
          }
          <ng-container [ngTemplateOutlet]="lockBtn" />
        </div>
      }

      @switch (section()) {
        @case ('staff') {
          <div class="pane pane--grid">
            <app-data-page
              searchPlaceholder="Name, code, email"
              [columns]="columns()"
              [rows]="rows()"
              [serverSide]="true"
              [total]="total()"
              [page]="page()"
              [pageSize]="pageSize()"
              [loading]="loading()"
              [errorMessage]="error()"
              (queryChange)="onQuery($event)"
            >
              <div leading class="toolbar toolbar--leading">
                <ng-container [ngTemplateOutlet]="backTitle" />
              </div>
              <div actions><ng-container [ngTemplateOutlet]="lockBtn" /></div>
            </app-data-page>
          </div>
        }
        @case ('clients') {
          <div class="pane pane--card">
            @if (selectedClient(); as client) {
              <app-credentials-card
                [clientId]="client.id"
                [credentialsSet]="client.credentialsSet"
                [credentialValues]="client.credentialValues"
                [showAccessLog]="false"
                (changed)="loadClients()"
              />
            }
          </div>
        }
        @default {
          <div class="cards">
            @if (canRevealClient) {
              <button type="button" class="card" (click)="open('clients')">
                <span class="card__body">
                  <span class="card__title">Client portal credentials</span>
                  <span class="card__sub">MCA, Income Tax, GST, PF, ESI and more</span>
                </span>
                <span class="card__go"><mat-icon>arrow_back</mat-icon></span>
              </button>
            }
            @if (canResetStaff) {
              <button type="button" class="card card--people" (click)="open('staff')">
                <span class="card__body">
                  <span class="card__title">People passwords</span>
                  <span class="card__sub">Staff you manage</span>
                </span>
                <span class="card__go"><mat-icon>arrow_back</mat-icon></span>
              </button>
            }
          </div>
        }
      }
    }
  `,
  styles: `
    :host {
      display: flex;
      flex: 1 1 0;
      flex-direction: column;
      min-height: 0;
    }
    .pane {
      padding: 0.75rem 0.25rem;
    }
    .pane--grid {
      display: flex;
      flex-direction: column;
      height: calc(100vh - 14rem);
      min-height: 24rem;
    }
    .pane--card {
      display: flex;
      flex-direction: column;
      height: calc(100vh - 13rem);
      min-height: 24rem;
    }
    .picker {
      width: min(22rem, 100%);
      --mat-form-field-container-height: 40px;
      --mat-form-field-container-vertical-padding: 8px;
    }
    .hint {
      color: var(--mat-sys-on-surface-variant);
    }
    .lock {
      display: flex;
      flex-direction: column;
      align-items: center;
      margin: 3rem auto;
      text-align: center;
    }
    .lock__icon {
      width: 3rem;
      height: 3rem;
      font-size: 3rem;
      color: var(--mat-sys-primary);
    }
    .lock__form {
      display: flex;
      flex-direction: column;
      align-items: stretch;
      gap: 0.25rem;
      width: min(24rem, 90vw);
    }
    .toolbar {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      padding: 0.75rem 0.25rem 0;
    }
    .toolbar__title {
      font: var(--mat-sys-title-medium);
    }
    .lock-btn {
      --mat-button-filled-container-color: var(--mat-sys-error);
      --mat-button-filled-label-text-color: var(--mat-sys-on-error);
      --mat-button-filled-container-shape: 0;
    }
    .toolbar--leading {
      padding: 0;
    }
    .toolbar__spacer {
      flex: 1;
    }
    .cards {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(13rem, 16rem));
      gap: 1rem;
      padding: 1rem 0.25rem;
    }
    .card {
      --card-bg: color-mix(in srgb, var(--mat-sys-primary) 62%, var(--mat-sys-scrim));
      --card-fg: var(--mat-sys-on-primary);
      position: relative;
      display: block;
      aspect-ratio: 16 / 10;
      overflow: hidden;
      padding: 0;
      border: 0;
      border-radius: 0;
      background: var(--card-bg);
      color: var(--card-fg);
      text-align: left;
      cursor: pointer;
      font: inherit;
      transition:
        transform 140ms ease,
        filter 140ms ease;
    }
    .card--people {
      --card-bg: var(--mat-sys-primary-container);
      --card-fg: var(--mat-sys-on-primary-container);
    }
    .card:hover {
      transform: translateY(-2px);
      filter: brightness(1.06);
    }
    .card:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 3px;
    }
    .card__body {
      position: absolute;
      inset: 0.9rem 3.2rem 0.9rem 1rem;
      display: flex;
      flex-direction: column;
      gap: 0.2rem;
    }
    .card__title {
      font: var(--mat-sys-title-medium);
      font-weight: 700;
    }
    .card__sub {
      font: var(--mat-sys-body-small);
      opacity: 0.85;
    }
    .card__go {
      position: absolute;
      right: 0.75rem;
      bottom: 0.75rem;
      display: grid;
      place-items: center;
      width: 2rem;
      height: 2rem;
      border-radius: 50%;
      background: var(--card-fg);
      color: var(--card-bg);
    }
    .card__go mat-icon {
      transform: rotate(180deg);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PasswordManagerPage {
  private readonly staff = inject(StaffRepository);
  private readonly clientRepo = inject(ClientRepository);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly session = inject(SessionService);

  protected readonly canResetStaff = this.session.can('users.reset_password');
  protected readonly canRevealClient = this.session.can('clients.reveal_credentials');

  // Staff
  private readonly items = signal<StaffMember[]>([]);
  protected readonly total = signal(0);
  protected readonly page = signal(1);
  protected readonly pageSize = signal(25);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  private search = '';

  // Clients
  protected readonly clients = signal<Client[]>([]);
  protected readonly clientsError = signal<string | null>(null);
  protected readonly clientId = signal<string | null>(null);
  protected readonly selectedClient = computed(
    () => this.clients().find((c) => c.id === this.clientId()) ?? null,
  );
  protected readonly clientText = signal('');
  protected readonly filteredClients = computed(() => {
    const q = this.clientText().trim().toLowerCase();
    const all = this.clients();
    if (!q || this.selectedClient()) return all;
    return all.filter((c) => `${c.clientCode} ${c.name}`.toLowerCase().includes(q));
  });

  protected readonly clientLabel = (id: string | null): string => {
    const c = this.clients().find((x) => x.id === id);
    return c ? `${c.clientCode} · ${c.name}` : '';
  };

  protected onClientInput(text: string): void {
    this.clientText.set(text);
    this.clientId.set(null);
  }

  protected pickClient(id: string): void {
    this.clientId.set(id);
    this.clientText.set(this.clientLabel(id));
  }

  protected clearClient(): void {
    this.clientText.set('');
    this.clientId.set(null);
  }

  // Lock: the page opens only after the admin re-enters their login password (checked by the
  // server). It locks again on demand and whenever the page is left. The password is never kept.
  private readonly auth = inject(AuthService);
  protected readonly unlockForm = inject(FormBuilder).nonNullable.group({ password: '' });
  protected readonly unlocked = signal(false);
  protected readonly unlocking = signal(false);
  protected readonly unlockError = signal<string | null>(null);
  protected readonly section = signal<'staff' | 'clients' | null>(null);

  protected unlock(): void {
    const password = this.unlockForm.controls.password.value;
    if (!password) {
      this.unlockError.set('Enter your password');
      return;
    }
    this.unlocking.set(true);
    this.unlockError.set(null);
    this.auth.verifyPassword(password).subscribe({
      next: () => {
        this.unlockForm.reset();
        this.unlocking.set(false);
        this.unlocked.set(true);
      },
      error: (e: unknown) => {
        this.unlockForm.reset();
        this.unlocking.set(false);
        this.unlockError.set(toApiError(e).message);
      },
    });
  }

  protected lock(): void {
    this.unlocked.set(false);
    this.section.set(null);
    this.items.set([]);
    this.total.set(0);
    this.clients.set([]);
    this.clientId.set(null);
    this.clientText.set('');
  }

  protected open(section: 'staff' | 'clients'): void {
    this.section.set(section);
    if (section === 'staff') this.load();
    else this.loadClients();
  }

  protected readonly rows = computed<StaffRow[]>(() =>
    this.items().map((user) => ({
      user,
      employeeCode: user.employeeCode,
      name: user.name,
      email: user.email,
      position: user.positionName ?? '—',
      status: user.active ? 'Active' : 'Inactive',
    })),
  );

  protected readonly columns = computed<ColDef<StaffRow>[]>(() => [
    { ...textColumn<StaffRow>('employeeCode', 'Code'), minWidth: 110, flex: 0.8, sortable: false },
    { ...textColumn<StaffRow>('name', 'Name', 2), minWidth: 150, sortable: false },
    { ...textColumn<StaffRow>('email', 'Email', 2), minWidth: 190, sortable: false },
    { ...textColumn<StaffRow>('position', 'Position', 2), minWidth: 170, sortable: false },
    { ...statusColumn<StaffRow>('status'), sortable: false },
    iconActionsColumn<StaffRow>([
      {
        icon: 'lock_reset',
        title: 'Reset password',
        // The server decides too: never yourself, only people below you, only active people.
        visible: (row) => row.user.canManage === true && row.user.active,
        run: (row) => this.reset(row.user),
      },
    ]),
  ]);

  protected onQuery(query: { search: string; page: number; pageSize: number }): void {
    this.search = query.search;
    this.page.set(query.page);
    this.pageSize.set(query.pageSize);
    this.load();
  }

  private load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.staff
      .list({ q: this.search, page: this.page(), pageSize: this.pageSize(), active: true })
      .subscribe({
        next: (result) => {
          this.items.set(result.items);
          this.total.set(result.total);
          this.loading.set(false);
        },
        error: (e: unknown) => {
          this.items.set([]);
          this.total.set(0);
          this.loading.set(false);
          this.error.set(toApiError(e).message);
        },
      });
  }

  protected loadClients(): void {
    this.clientRepo.listAll().subscribe({
      next: (list) => this.clients.set(list),
      error: (e: unknown) => this.clientsError.set(toApiError(e).message),
    });
  }

  private reset(user: StaffMember): void {
    this.dialog
      .open(PasswordPromptDialog, {
        data: {
          title: `Reset password for ${user.name}`,
          message:
            'A new temporary password is generated and shown once. Their current password stops working, they are signed out everywhere and must choose their own at next sign-in. Confirm with your own password. This is logged.',
          confirmLabel: 'Reset password',
        },
      })
      .afterClosed()
      .subscribe((password?: string) => {
        if (!password) return;
        this.staff.resetPassword(user.id, password).subscribe({
          next: ({ temporaryPassword }) =>
            this.dialog.open(TemporaryPasswordDialog, {
              disableClose: true,
              data: {
                name: user.name,
                employeeCode: user.employeeCode,
                email: user.email,
                password: temporaryPassword,
                reason: 'reset',
              },
            }),
          error: (e: unknown) =>
            this.snackBar.open(toApiError(e).message, 'OK', { duration: 7000 }),
        });
      });
  }
}
