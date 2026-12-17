import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Router } from '@angular/router';
import { PasswordPolicyService } from '../../../core/http/password-policy.service';
import { toApiError } from '../../../core/http/api-error';
import { AuthCard } from '../../../shared/components/auth-card/auth-card';
import { rememberFirmId } from '../data/last-firm-id';
import { InviteSummary } from '../domain/auth.models';
import { AuthRepository } from '../domain/auth.repository';

/** The token is the URL fragment (/accept-invite#<token>), which browsers never send to a server. */
function tokenFromFragment(): string | null {
  const token = window.location.hash.replace(/^#/, '');
  return /^[A-Za-z0-9_-]{20,200}$/.test(token) ? token : null;
}

type State = 'loading' | 'invalid' | 'ready' | 'done';

/**
 * Public page of the owner invite that the platform app creates with a new tenant: the owner
 * chooses a password once, then signs in normally.
 */
@Component({
  selector: 'app-accept-invite-page',
  imports: [
    AuthCard,
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
  ],
  template: `
    <app-auth-card [heading]="state() === 'done' ? 'Password saved' : 'Set up your account'">
      <p authSubtitle>
        @switch (state()) {
          @case ('ready') {
            Welcome to {{ invite()?.tenantName }}, {{ invite()?.name }}. Choose your password.
            You sign in with Firm ID <strong>{{ invite()?.firmCode }}</strong> and username
            <strong>{{ invite()?.username }}</strong>.
          }
          @case ('done') {
            Your account is ready. Sign in with Firm ID
            <strong>{{ invite()?.firmCode }}</strong>, username
            <strong>{{ invite()?.username }}</strong> and your new password.
          }
          @case ('invalid') {
            This invite link is invalid, has expired or was already used. Ask for a new one.
          }
          @default {
            Checking your invite link...
          }
        }
      </p>
      @switch (state()) {
        @case ('loading') {
          <mat-progress-bar mode="indeterminate" />
        }
        @case ('ready') {
          <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
            <mat-form-field appearance="outline">
              <mat-label>Password</mat-label>
              <input matInput type="password" formControlName="next" autocomplete="new-password" />
              <mat-hint>{{ passwordPolicy().hint }}</mat-hint>
              @if (form.controls.next.invalid && form.controls.next.touched) {
                <mat-error>Use at least {{ passwordPolicy().minLength }} characters</mat-error>
              }
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Repeat password</mat-label>
              <input
                matInput
                type="password"
                formControlName="repeat"
                autocomplete="new-password"
              />
              @if (form.hasError('mismatch') && form.controls.repeat.touched) {
                <mat-error>The passwords do not match</mat-error>
              }
            </mat-form-field>
            @if (error()) {
              <p class="auth-card__error" role="alert">{{ error() }}</p>
            }
            <div class="auth-card__actions">
              <span></span>
              <button mat-flat-button type="submit" [disabled]="saving()">
                <mat-icon>lock_reset</mat-icon> Save password
              </button>
            </div>
          </form>
        }
        @default {
          <div class="auth-card__actions">
            <span></span>
            <button mat-flat-button type="button" (click)="toLogin()">
              <mat-icon>login</mat-icon> Go to sign in
            </button>
          </div>
        }
      }
    </app-auth-card>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AcceptInvitePage implements OnInit {
  private readonly repo = inject(AuthRepository);
  private readonly router = inject(Router);
  private token: string | null = null;

  private readonly policies = inject(PasswordPolicyService);
  /** The server's active policy (PASSWORD_POLICY): shown to help, the server decides. */
  protected readonly passwordPolicy = this.policies.policy;
  protected readonly state = signal<State>('loading');
  protected readonly invite = signal<InviteSummary | null>(null);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly form = inject(FormBuilder).nonNullable.group(
    {
      next: ['', [Validators.required, this.policies.minLengthValidator]],
      repeat: ['', Validators.required],
    },
    {
      validators: (group) =>
        group.get('next')?.value === group.get('repeat')?.value ? null : { mismatch: true },
    },
  );

  ngOnInit(): void {
    this.token = tokenFromFragment();
    // Keep the token out of the browser history once it has been read.
    window.history.replaceState(null, '', window.location.pathname);
    if (!this.token) {
      this.state.set('invalid');
      return;
    }
    this.repo.inspectInvite(this.token).subscribe({
      next: (invite) => {
        this.invite.set(invite);
        this.state.set('ready');
      },
      error: () => this.state.set('invalid'),
    });
  }

  protected submit(): void {
    // The policy may have loaded after the last keystroke.
    this.form.controls.next.updateValueAndValidity();
    this.form.markAllAsTouched();
    if (this.form.invalid || this.saving() || !this.token) return;
    this.saving.set(true);
    this.error.set(null);
    this.repo.acceptInvite(this.token, this.form.getRawValue().next).subscribe({
      next: () => {
        this.token = null;
        const firmCode = this.invite()?.firmCode;
        if (firmCode) rememberFirmId(firmCode);
        this.state.set('done');
      },
      error: (e: unknown) => {
        this.saving.set(false);
        const apiError = toApiError(e);
        if (apiError.status === 404 || apiError.status === 409) this.state.set('invalid');
        else this.error.set(apiError.message);
      },
    });
  }

  protected toLogin(): void {
    void this.router.navigateByUrl('/login');
  }
}
