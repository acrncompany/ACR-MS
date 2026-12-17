import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { Router } from '@angular/router';
import { PasswordPolicyService } from '../../../core/http/password-policy.service';
import { AuthService } from '../../../core/auth/auth.service';
import { SessionService } from '../../../core/auth/session.service';
import { toApiError } from '../../../core/http/api-error';
import { AuthCard } from '../../../shared/components/auth-card/auth-card';

/**
 * Shown to a user whose admin set a temporary password: they must choose their own before
 * anything else works. The server blocks every other endpoint until then.
 */
@Component({
  selector: 'app-change-password-page',
  imports: [
    AuthCard,
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
  ],
  template: `
    <app-auth-card heading="Choose your password">
      <p authSubtitle>
        @if (forced()) {
          Your administrator gave you a temporary password. Choose your own to continue.
        } @else {
          Choose a new password.
        }
      </p>
      <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <mat-form-field appearance="outline">
          <mat-label>{{ forced() ? 'Temporary password' : 'Current password' }}</mat-label>
          <input
            matInput
            type="password"
            formControlName="current"
            autocomplete="current-password"
          />
          @if (form.controls.current.invalid && form.controls.current.touched) {
            <mat-error>Required</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>New password</mat-label>
          <input matInput type="password" formControlName="next" autocomplete="new-password" />
          <mat-hint>{{ passwordPolicy().hint }}</mat-hint>
          @if (form.controls.next.invalid && form.controls.next.touched) {
            <mat-error>Use at least {{ passwordPolicy().minLength }} characters</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Repeat new password</mat-label>
          <input matInput type="password" formControlName="repeat" autocomplete="new-password" />
          @if (form.hasError('mismatch') && form.controls.repeat.touched) {
            <mat-error>The passwords do not match</mat-error>
          }
        </mat-form-field>
        @if (error()) {
          <p class="auth-card__error" role="alert">{{ error() }}</p>
        }
        <div class="auth-card__actions">
          <button mat-button type="button" (click)="signOut()">Sign out</button>
          <button mat-flat-button type="submit" [disabled]="saving()">
            <mat-icon>lock_reset</mat-icon> Save password
          </button>
        </div>
      </form>
    </app-auth-card>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ChangePasswordPage {
  private readonly auth = inject(AuthService);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);

  private readonly policies = inject(PasswordPolicyService);
  /** The server's active policy (PASSWORD_POLICY): shown to help, the server decides. */
  protected readonly passwordPolicy = this.policies.policy;
  protected readonly forced = () => this.session.user()?.mustChangePassword === true;
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly form = inject(FormBuilder).nonNullable.group(
    {
      current: ['', Validators.required],
      next: ['', [Validators.required, this.policies.minLengthValidator]],
      repeat: ['', Validators.required],
    },
    {
      validators: (group) =>
        group.get('next')?.value === group.get('repeat')?.value ? null : { mismatch: true },
    },
  );

  protected submit(): void {
    // The policy may have loaded after the last keystroke.
    this.form.controls.next.updateValueAndValidity();
    this.form.markAllAsTouched();
    if (this.form.invalid || this.saving()) return;
    const { current, next } = this.form.getRawValue();
    this.saving.set(true);
    this.error.set(null);
    this.auth.changePassword(current, next).subscribe({
      next: () => void this.router.navigateByUrl('/'),
      error: (e: unknown) => {
        this.saving.set(false);
        this.error.set(toApiError(e).message);
      },
    });
  }

  protected signOut(): void {
    this.auth.logout().subscribe({ error: () => undefined });
  }
}
