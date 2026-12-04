import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTabsModule } from '@angular/material/tabs';
import { forkJoin } from 'rxjs';
import { SessionService } from '../../../core/auth/session.service';
import { AppConfigService } from '../../../core/config/app-config.service';
import { toApiError } from '../../../core/http/api-error';
import { formatDateTime } from '../../../shared/utils/date';
import {
  CREDENTIAL_CATEGORIES,
  CredentialAuditEntry,
  CredentialKey,
  CredentialLogin,
  MAX_DIRECTOR_LOGINS,
  credentialLabel,
  directorLogin,
  directorNumbers,
  MAX_OTHER_LOGINS,
  otherLogin,
  otherNumbers,
  isPlainCredential,
} from '../domain/client.models';
import { ClientRepository } from '../domain/client.repository';
import { PasswordPromptDialog } from './password-prompt-dialog';

/** How long a revealed secret stays on screen before it is masked again. */
const REVEAL_SECONDS = 30;
const MASK = '••••••••••';

/**
 * Portal credentials of a CLIENT. Always masked; "Reveal" needs `clients.reveal_credentials` and every
 * reveal is audited by the repository. A secret is only held in memory while it is shown.
 */
@Component({
  selector: 'app-credentials-card',
  imports: [
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatTabsModule,
    NgTemplateOutlet,
  ],
  template: `
    <mat-card appearance="outlined" class="card">
      <div class="head">
        <h2><mat-icon>key</mat-icon> Portal credentials</h2>
      </div>

      <mat-tab-group
        animationDuration="0ms"
        class="tabs"
        (selectedIndexChange)="placeFullName($event)"
      >
        @for (cat of categories; track cat.key) {
          <mat-tab>
            <ng-template mat-tab-label>
              <mat-icon class="tab-icon">{{ cat.icon }}</mat-icon>
              {{ cat.title }}
              @if (countSet(cat.key); as n) {
                <span class="count" [attr.aria-label]="n + ' saved'">{{ n }}</span>
              }
            </ng-template>

            <p class="cat-name" [style.padding-left.px]="fullNameOffset()">{{ cat.fullName }}</p>

            @for (section of cat.sections; track $index) {
              <section class="group" [class.group--plain]="!section.title">
                @if (section.title) {
                  <header class="group__head">
                    <h3>{{ section.title }}</h3>
                    @if (section.hint) {
                      <span class="note">{{ section.hint }}</span>
                    }
                  </header>
                }
                <div class="tiles group__body">
                  @for (l of section.logins; track l.idKey) {
                    <ng-container
                      [ngTemplateOutlet]="tile"
                      [ngTemplateOutletContext]="{ $implicit: l }"
                    />
                  }
                  @if (section.directors) {
                    @for (n of directorList(); track n) {
                      <ng-container
                        [ngTemplateOutlet]="tile"
                        [ngTemplateOutletContext]="{ $implicit: director(n) }"
                      />
                    }
                    @if (canEdit() && directorList().length < maxDirectors) {
                      <button type="button" class="add" (click)="addDirector()">
                        <mat-icon>person_add</mat-icon> Add director
                      </button>
                    }
                  }
                  @if (section.extras) {
                    @for (n of otherList(); track n) {
                      <ng-container
                        [ngTemplateOutlet]="tile"
                        [ngTemplateOutletContext]="{ $implicit: other(n) }"
                      />
                    }
                    @if (canEdit() && otherList().length < maxOthers) {
                      <button type="button" class="add" (click)="addOther()">
                        <mat-icon>add</mat-icon> Add another login
                      </button>
                    }
                  }
                </div>
              </section>
            }
          </mat-tab>
        }
      </mat-tab-group>

      @if (showAccessLog() && (canReveal || canEdit()) && audit().length) {
        <h3 class="log-title">Recent access</h3>
        <ul class="audit">
          @for (entry of audit().slice(0, 5); track entry.id) {
            <li>
              {{ entry.userName }} {{ entry.action }} {{ labelOf(entry.key) }} ·
              {{ at(entry.at) }}
            </li>
          }
        </ul>
      }
    </mat-card>

    <ng-template #tile let-login>
      <section class="tile" [class.tile--set]="loginState(login) !== 'empty'">
        <header class="tile__head">
          @if (editingLogin() === login.idKey && login.titleKey) {
            <mat-form-field appearance="outline" subscriptSizing="dynamic" class="edit-field">
              <input
                matInput
                type="text"
                autocomplete="off"
                maxlength="60"
                aria-label="Login heading"
                placeholder="Heading"
                [value]="newTitle()"
                #titleIn
                (input)="newTitle.set(titleIn.value)"
                (keydown.enter)="save(login)"
                (keydown.escape)="cancelEdit()"
              />
            </mat-form-field>
          } @else {
            <span class="tile__title">{{ titleOf(login) }}</span>
          }
          <span class="tile__status">
            @if (loginState(login) !== 'empty' || !canEdit()) {
              <span class="chip chip--{{ loginState(login) }}">{{ stateText(login) }}</span>
            }
            @if (canEdit()) {
              @if (editingLogin() === login.idKey) {
                <button
                  mat-icon-button
                  type="button"
                  (click)="save(login)"
                  aria-label="Save login"
                  title="Save (leave a box empty to keep what is stored)"
                >
                  <mat-icon>check</mat-icon>
                </button>
                <button
                  mat-icon-button
                  type="button"
                  (click)="cancelEdit()"
                  aria-label="Cancel"
                  title="Cancel"
                >
                  <mat-icon>close</mat-icon>
                </button>
              } @else {
                <button
                  mat-icon-button
                  type="button"
                  (click)="edit(login)"
                  [attr.aria-label]="loginState(login) === 'empty' ? 'Add login' : 'Change login'"
                  [title]="loginState(login) === 'empty' ? 'Add login' : 'Change login'"
                >
                  <mat-icon>edit</mat-icon>
                </button>
              }
            }
          </span>
        </header>

        @if (editingLogin() === login.idKey) {
          <div class="row">
            <span class="label">{{ login.idLabel }}</span>
            <mat-form-field appearance="outline" subscriptSizing="dynamic" class="edit-field">
              <input
                matInput
                type="text"
                autocomplete="off"
                [attr.aria-label]="login.idLabel"
                [placeholder]="isSet(login.idKey) ? 'Unchanged' : ''"
                [value]="newId()"
                #idIn
                (input)="newId.set(idIn.value)"
                (keydown.enter)="save(login)"
                (keydown.escape)="cancelEdit()"
              />
            </mat-form-field>
          </div>
          <div class="row">
            <span class="label">Password</span>
            <mat-form-field appearance="outline" subscriptSizing="dynamic" class="edit-field">
              <input
                matInput
                type="password"
                autocomplete="new-password"
                aria-label="Password"
                [placeholder]="isSet(login.passwordKey) ? 'Unchanged' : ''"
                [value]="newPassword()"
                #pwIn
                (input)="newPassword.set(pwIn.value)"
                (keydown.enter)="save(login)"
                (keydown.escape)="cancelEdit()"
              />
            </mat-form-field>
          </div>
        } @else {
          <ng-container
            [ngTemplateOutlet]="secret"
            [ngTemplateOutletContext]="{ key: login.idKey, label: login.idLabel }"
          />
          <ng-container
            [ngTemplateOutlet]="secret"
            [ngTemplateOutletContext]="{ key: login.passwordKey, label: 'Password' }"
          />
        }
      </section>
    </ng-template>

    <ng-template #secret let-key="key" let-label="label">
      <div class="row">
        <span class="label">{{ label }}</span>
        <span
          class="value"
          [class.value--revealed]="revealed()[key] !== undefined"
          [attr.aria-label]="
            label + (!isSet(key) ? ' (not set)' : plainValue(key) !== undefined ? '' : ' (masked)')
          "
        >
          @if (!isSet(key)) {
            <em>Not set</em>
          } @else if (plainValue(key) !== undefined) {
            {{ plainValue(key) }}
          } @else if (revealed()[key] !== undefined) {
            {{ revealed()[key] }}
          } @else {
            {{ mask }}
          }
        </span>
        @if (plainValue(key) !== undefined) {
          <button
            mat-icon-button
            type="button"
            (click)="copyPlain(key)"
            aria-label="Copy"
            title="Copy"
          >
            <mat-icon>content_copy</mat-icon>
          </button>
        } @else if (isSet(key) && canReveal) {
          @if (revealed()[key] !== undefined) {
            <button
              mat-icon-button
              type="button"
              (click)="copy(key)"
              aria-label="Copy"
              title="Copy"
            >
              <mat-icon>content_copy</mat-icon>
            </button>
            <button
              mat-icon-button
              type="button"
              (click)="hide(key)"
              aria-label="Hide"
              title="Hide"
            >
              <mat-icon>visibility_off</mat-icon>
            </button>
          } @else {
            <button
              mat-icon-button
              type="button"
              (click)="reveal(key)"
              aria-label="Reveal"
              title="Reveal (asks for your password)"
            >
              <mat-icon>visibility</mat-icon>
            </button>
          }
        }
      </div>
    </ng-template>
  `,
  styles: `
    :host {
      display: flex;
      flex: 1 1 0;
      flex-direction: column;
      align-self: stretch;
      min-height: 0;
    }
    .card {
      --mat-card-outlined-container-shape: 0;
      flex: 1 1 0;
      min-height: 0;
      border-radius: 0;
      padding: 1rem 1.25rem;
    }
    .tabs {
      flex: 1 1 0;
      min-height: 0;
    }
    .tabs ::ng-deep .mat-mdc-tab-body-wrapper {
      flex: 1 1 0;
      min-height: 0;
    }
    .tabs ::ng-deep .mat-mdc-tab-body-content {
      overflow: auto;
    }
    .head {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      justify-content: space-between;
      gap: 0.5rem;
      margin-bottom: 0.5rem;
    }
    h2 {
      display: flex;
      align-items: center;
      gap: 0.4rem;
      margin: 0;
      font: var(--mat-sys-title-medium);
    }
    .group {
      margin-top: 1rem;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 0;
      background: var(--mat-sys-surface);
    }
    .group--plain {
      border: 0;
      background: transparent;
    }
    .group__head {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 0.25rem 0.75rem;
      padding: 0.5rem 1rem;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      background: var(--mat-sys-surface-container-low);
    }
    .group__body {
      padding: 0.25rem;
    }
    .group--plain .group__body {
      padding: 0.5rem 0 0;
    }
    h3 {
      margin: 0;
      font: var(--mat-sys-label-large);
      color: var(--mat-sys-primary);
    }
    .note,
    .cat-name {
      margin: 0.25rem 0;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
    /* The full name stays in place while the logins below it scroll. */
    .cat-name {
      position: sticky;
      top: 0;
      z-index: 1;
      margin: 0;
      padding-block: 0.25rem;
      background: var(--mat-sys-surface);
    }
    /* All tabs share the width and wrap their text, so the tab bar never scrolls. */
    .tabs ::ng-deep .mat-mdc-tab-header-pagination {
      display: none;
    }
    .tabs ::ng-deep .mat-mdc-tab {
      flex: 1 1 0;
      min-width: 0;
      padding: 0 0.75rem;
    }
    .tabs ::ng-deep .mdc-tab__text-label {
      min-width: 0;
    }
    .tab-icon {
      margin-right: 0.4rem;
      flex: none;
    }
    .count {
      margin-left: 0.4rem;
      padding: 0 0.45rem;
      border-radius: 999px;
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
      font: var(--mat-sys-label-small);
    }
    .tiles {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(19rem, 1fr));
      gap: 0.25rem;
    }
    .tile {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
      padding: 0.5rem 0.75rem;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 0;
      background: var(--mat-sys-surface-container-low);
    }
    .tile--set {
      border-color: var(--mat-sys-primary);
    }
    .tile__head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
    }
    .tile__title {
      font: var(--mat-sys-title-small);
    }
    .tile__status {
      display: flex;
      align-items: center;
      gap: 0.25rem;
    }
    .chip {
      padding: 0.1rem 0.5rem;
      border-radius: 999px;
      font: var(--mat-sys-label-small);
      background: var(--mat-sys-surface-container-highest);
      color: var(--mat-sys-on-surface-variant);
    }
    .chip--full {
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    .chip--partial {
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .row {
      display: flex;
      align-items: center;
      gap: 0.25rem;
      height: 2.5rem;
      box-sizing: border-box;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .label {
      width: 5.5rem;
      flex: none;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
    .value {
      flex: 1;
      min-width: 0;
      overflow-wrap: anywhere;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      letter-spacing: 0.04em;
    }
    .value--revealed {
      color: var(--mat-sys-primary);
      font-weight: 600;
    }
    .edit-field {
      flex: 1;
      min-width: 0;
      margin: 0;
      --mat-form-field-container-height: 36px;
      --mat-form-field-container-vertical-padding: 6px;
    }
    .add {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 0.4rem;
      min-height: 5rem;
      border: 1px dashed var(--mat-sys-outline);
      border-radius: 0;
      background: transparent;
      color: var(--mat-sys-primary);
      font: var(--mat-sys-label-large);
      cursor: pointer;
    }
    .add:hover {
      background: var(--mat-sys-surface-container);
    }
    .log-title {
      margin-top: 1.5rem;
    }
    .audit {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .audit li {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
      padding: 0.15rem 0;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CredentialsCard {
  readonly clientId = input.required<string>();
  /** Fields that have a value on the client (from the client list; never the values). */
  /** Show the "Recent access" list under the card (hidden in the Password Manager). */
  readonly showAccessLog = input(true);
  readonly credentialsSet = input<CredentialKey[]>([]);
  /** Stored user IDs in plain text (passwords are never in it). */
  readonly credentialValues = input<Record<CredentialKey, string>>({});
  /** Work sheet the secrets are being opened from, recorded in the audit trail. */
  readonly worksheetId = input<string | null>(null);
  /** Emits the field label after a successful reveal (the sheet logs it in its history). */
  readonly revealedField = output<string>();
  /** Emits after a secret was changed so the parent can refresh its client list. */
  readonly changed = output<void>();

  private readonly repo = inject(ClientRepository);
  private readonly session = inject(SessionService);
  private readonly snackBar = inject(MatSnackBar);
  private readonly dialog = inject(MatDialog);
  private readonly locale = inject(AppConfigService).config.locale.locale;

  protected readonly mask = MASK;
  protected readonly categories = CREDENTIAL_CATEGORIES;
  protected readonly maxDirectors = MAX_DIRECTOR_LOGINS;
  protected readonly maxOthers = MAX_OTHER_LOGINS;
  protected readonly canReveal = this.session.can('clients.reveal_credentials');
  protected readonly canEdit = computed(() => this.session.can('clients.edit'));
  protected readonly revealed = signal<Partial<Record<CredentialKey, string>>>({});
  /** The login (its user-ID key) being edited, and the two values typed so far. */
  protected readonly editingLogin = signal<CredentialKey | null>(null);
  protected readonly newId = signal('');
  protected readonly newPassword = signal('');
  protected readonly audit = signal<CredentialAuditEntry[]>([]);
  private readonly setLocally = signal<Set<CredentialKey>>(new Set());
  /** User IDs saved in this session, shown until the client list is reloaded. */
  private readonly idsLocally = signal<Record<CredentialKey, string>>({});
  private readonly extraDirectors = signal(0);
  private readonly extraOthers = signal(0);
  protected readonly newTitle = signal('');
  private readonly timers = new Map<CredentialKey, ReturnType<typeof setTimeout>>();

  /** Director logins shown: those stored, those just added, and always at least one. */
  protected readonly directorList = computed(() => {
    const keys = [...this.credentialsSet(), ...this.setLocally()];
    const nums = new Set([1, ...directorNumbers(keys)]);
    for (let i = 1; i <= this.extraDirectors(); i++) nums.add(i);
    return [...nums].sort((x, y) => x - y);
  });

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** Left edge of the selected tab, so its full name sits right under it. */
  protected readonly fullNameOffset = signal(0);

  protected placeFullName(index: number): void {
    const tab = this.host.nativeElement.querySelectorAll<HTMLElement>('.mat-mdc-tab')[index];
    this.fullNameOffset.set(tab ? tab.offsetLeft : 0);
  }

  /** Extra "Other" logins shown: those stored and those just added (the built-in one is separate). */
  protected readonly otherList = computed(() => {
    const keys = [...this.credentialsSet(), ...this.setLocally()];
    const nums = new Set(otherNumbers(keys));
    for (let i = 1; i <= this.extraOthers(); i++) nums.add(i);
    return [...nums].sort((x, y) => x - y);
  });

  constructor() {
    afterNextRender(() => this.placeFullName(0));
    inject(DestroyRef).onDestroy(() => this.clearAll());
    // A different client means different secrets: forget anything revealed for the old one.
    effect(() => {
      this.clientId();
      // Only the client id may re-run this: the repository reads signals of its own.
      untracked(() => {
        this.clearAll();
        this.setLocally.set(new Set());
        this.idsLocally.set({});
        this.extraDirectors.set(0);
        this.extraOthers.set(0);
        this.loadAudit();
      });
    });
  }

  protected director(n: number): CredentialLogin {
    return directorLogin(n);
  }

  protected other(n: number): CredentialLogin {
    return otherLogin(n);
  }

  protected addOther(): void {
    this.extraOthers.set(Math.max(0, ...this.otherList()) + 1);
  }

  /** The heading shown on a login: the saved one when it has a heading, else its default. */
  protected titleOf(login: CredentialLogin): string {
    return (login.titleKey && this.plainValue(login.titleKey)) || login.title;
  }

  protected addDirector(): void {
    this.extraDirectors.set(Math.max(...this.directorList()) + 1);
  }

  /** The user ID to show in plain text, or undefined for a password / an ID that is not set. */
  protected plainValue(key: CredentialKey): string | undefined {
    if (!isPlainCredential(key)) return undefined;
    return this.idsLocally()[key] ?? this.credentialValues()[key];
  }

  protected isSet(key: CredentialKey): boolean {
    return this.credentialsSet().includes(key) || this.setLocally().has(key);
  }

  protected loginState(login: CredentialLogin): 'full' | 'partial' | 'empty' {
    const n = Number(this.isSet(login.idKey)) + Number(this.isSet(login.passwordKey));
    return n === 2 ? 'full' : n === 1 ? 'partial' : 'empty';
  }

  protected stateText(login: CredentialLogin): string {
    const state = this.loginState(login);
    return state === 'full' ? 'Saved' : state === 'partial' ? 'Incomplete' : 'Not set';
  }

  /** Number of saved logins in a category (shown on its tab). */
  protected countSet(categoryKey: string): number {
    const cat = CREDENTIAL_CATEGORIES.find((c) => c.key === categoryKey);
    if (!cat) return 0;
    let count = 0;
    for (const section of cat.sections) {
      const logins = [
        ...section.logins,
        ...(section.directors ? this.directorList().map((n) => directorLogin(n)) : []),
        ...(section.extras ? this.otherList().map((n) => otherLogin(n)) : []),
      ];
      for (const l of logins) if (this.loginState(l) !== 'empty') count++;
    }
    return count;
  }

  protected labelOf(key: CredentialKey): string {
    return credentialLabel(key);
  }

  protected at(iso: string): string {
    return formatDateTime(iso, this.locale);
  }

  protected copyPlain(key: CredentialKey): void {
    this.copyText(this.plainValue(key));
  }

  protected copy(key: CredentialKey): void {
    this.copyText(this.revealed()[key]);
  }

  private copyText(value: string | undefined): void {
    if (value === undefined) return;
    void navigator.clipboard.writeText(value).then(
      () => this.snackBar.open('Copied', undefined, { duration: 1500 }),
      () => this.snackBar.open('Could not copy', 'OK', { duration: 3000 }),
    );
  }

  /**
   * Asks for the user's current password first (re-authentication); the server also checks the
   * permission, rate limits and writes the audit entry. A wrong password or a block is shown as
   * the server's message. The value is masked again after 30 seconds.
   */
  protected reveal(key: CredentialKey): void {
    const label = credentialLabel(key);
    this.dialog
      .open(PasswordPromptDialog, {
        data: {
          title: `Show ${label}`,
          message: 'Confirm your password to show this credential. The access is logged.',
          confirmLabel: 'Show',
        },
      })
      .afterClosed()
      .subscribe((password?: string) => {
        if (!password) return;
        this.repo.revealCredential(this.clientId(), key, password, this.worksheetId()).subscribe({
          next: (value) => {
            this.revealed.update((all) => ({ ...all, [key]: value }));
            this.clearTimer(key);
            this.timers.set(
              key,
              setTimeout(() => this.hide(key), REVEAL_SECONDS * 1000),
            );
            this.revealedField.emit(label);
            this.loadAudit();
          },
          error: (e: unknown) => {
            this.snackBar.open(toApiError(e).message, 'OK', { duration: 7000 });
            this.loadAudit();
          },
        });
      });
  }

  protected hide(key: CredentialKey): void {
    this.clearTimer(key);
    this.revealed.update((all) => {
      const next = { ...all };
      delete next[key];
      return next;
    });
  }

  protected edit(login: CredentialLogin): void {
    this.newTitle.set(login.titleKey ? (this.plainValue(login.titleKey) ?? '') : '');
    this.newId.set('');
    this.newPassword.set('');
    this.editingLogin.set(login.idKey);
  }

  protected cancelEdit(): void {
    this.editingLogin.set(null);
    this.newId.set('');
    this.newPassword.set('');
    this.newTitle.set('');
  }

  /** Writes the user ID and/or password typed (write-only); an empty box keeps the stored value. */
  protected save(login: CredentialLogin): void {
    const entries: [CredentialKey, string][] = [];
    const title = this.newTitle().trim();
    if (login.titleKey && title && title !== this.plainValue(login.titleKey)) {
      entries.push([login.titleKey, title]);
    }
    if (this.newId().trim()) entries.push([login.idKey, this.newId().trim()]);
    if (this.newPassword().trim()) entries.push([login.passwordKey, this.newPassword().trim()]);
    if (!entries.length) {
      this.cancelEdit();
      return;
    }
    forkJoin(
      entries.map(([key, value]) =>
        this.repo.updateCredential(this.clientId(), key, value, this.worksheetId()),
      ),
    ).subscribe({
      next: () => {
        for (const [key] of entries) this.hide(key);
        this.idsLocally.update((all) => {
          const next = { ...all };
          for (const [key, value] of entries) if (isPlainCredential(key)) next[key] = value;
          return next;
        });
        this.setLocally.update((set) => {
          const next = new Set(set);
          for (const [key] of entries) next.add(key);
          return next;
        });
        this.cancelEdit();
        this.snackBar.open(`${login.title} updated for all work sheets`, 'OK', { duration: 4000 });
        this.changed.emit();
        this.loadAudit();
      },
      error: (e: unknown) => {
        this.snackBar.open(toApiError(e).message, 'OK', { duration: 6000 });
        this.loadAudit();
      },
    });
  }

  private loadAudit(): void {
    if (!this.canReveal && !this.canEdit()) return;
    this.repo.credentialAudit(this.clientId()).subscribe({
      next: (list) => this.audit.set(list),
      error: () => this.audit.set([]),
    });
  }

  private clearTimer(key: CredentialKey): void {
    const timer = this.timers.get(key);
    if (timer) clearTimeout(timer);
    this.timers.delete(key);
  }

  private clearAll(): void {
    for (const key of [...this.timers.keys()]) this.clearTimer(key);
    this.revealed.set({});
    this.editingLogin.set(null);
    this.newId.set('');
    this.newPassword.set('');
  }
}
