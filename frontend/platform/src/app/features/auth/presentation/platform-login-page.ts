import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { Router } from '@angular/router';
import { AppConfigService } from '../../../../../../src/app/core/config/app-config.service';
import { toApiError } from '../../../../../../src/app/core/http/api-error';
import { AuthCard } from '../../../../../../src/app/shared/components/auth-card/auth-card';
import { PlatformAuthService } from '../../../core/auth/platform-auth.service';

/** Platform sign-in: username (or email, in the same field) + password. One generic error. */
@Component({
  selector: 'app-platform-login-page',
  imports: [
    AuthCard,
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
  ],
  template: `
    <app-auth-card [heading]="productName">
      <p authSubtitle>Super admin sign-in. Tenants sign in on their own app, not here.</p>
      <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <mat-form-field appearance="outline">
          <mat-label>Username</mat-label>
          <input matInput formControlName="username" autocomplete="username" />
          <mat-hint>Your username or email</mat-hint>
          @if (form.controls.username.invalid && form.controls.username.touched) {
            <mat-error>Enter your username</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Password</mat-label>
          <input
            matInput
            type="password"
            formControlName="password"
            autocomplete="current-password"
          />
          @if (form.controls.password.invalid && form.controls.password.touched) {
            <mat-error>Enter your password</mat-error>
          }
        </mat-form-field>
        @if (error(); as message) {
          <p class="auth-card__error" role="alert">{{ message }}</p>
        }
        <div class="auth-card__actions">
          <span></span>
          <button mat-flat-button type="submit" [disabled]="loading()">
            <mat-icon>login</mat-icon> {{ loading() ? 'Signing in…' : 'Sign in' }}
          </button>
        </div>
      </form>
    </app-auth-card>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlatformLoginPage {
  private readonly auth = inject(PlatformAuthService);
  private readonly router = inject(Router);
  protected readonly productName = inject(AppConfigService).config.branding.productName;
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly form = inject(FormBuilder).nonNullable.group({
    username: ['', [Validators.required, Validators.pattern(/\S/)]],
    password: ['', Validators.required],
  });

  protected submit(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.loading()) return;
    const { username, password } = this.form.getRawValue();
    this.loading.set(true);
    this.error.set(null);
    this.auth.login(username.trim(), password).subscribe({
      next: () => void this.router.navigateByUrl('/'),
      error: (e: unknown) => {
        const error = toApiError(e);
        this.error.set(error.status === 401 ? 'Invalid credentials' : error.message);
        this.loading.set(false);
      },
    });
  }
}
