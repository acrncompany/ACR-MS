import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import { AppConfigService } from '../../../core/config/app-config.service';
import { AuthService } from '../../../core/auth/auth.service';
import { readLastFirmId, rememberFirmId } from '../data/last-firm-id';

@Component({
  selector: 'app-login-page',
  imports: [ReactiveFormsModule, MatButtonModule, MatCardModule, MatIconModule],
  templateUrl: './login-page.html',
  styleUrl: './login-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoginPage {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  private readonly appConfig = inject(AppConfigService).config;
  protected readonly branding = this.appConfig.branding;
  protected readonly highlights = this.appConfig.branding.highlights ?? [];
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly hidePassword = signal(true);

  protected readonly form = this.fb.nonNullable.group({
    firmCode: [readLastFirmId(), [Validators.required, Validators.maxLength(64)]],
    username: ['', [Validators.required, Validators.maxLength(254)]],
    password: ['', Validators.required],
  });

  protected invalid(name: 'firmCode' | 'username' | 'password'): boolean {
    const control = this.form.controls[name];
    return control.invalid && control.touched;
  }

  protected submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.loading.set(true);
    this.error.set(null);
    const credentials = this.form.getRawValue();
    // Both names are case-insensitive on the server; the Firm ID is shown in capitals.
    const firmCode = credentials.firmCode.trim().toUpperCase();
    const username = credentials.username.trim();
    this.auth.login({ ...credentials, firmCode, username }).subscribe({
      next: () => {
        rememberFirmId(firmCode);
        void this.router.navigateByUrl('/');
      },
      error: (e: unknown) => {
        this.error.set(this.messageFor(e));
        this.loading.set(false);
      },
    });
  }

  private messageFor(error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      if (error.status === 0)
        return 'Cannot reach the server. Check your connection and try again.';
      if (error.status === 429) return 'Too many attempts. Please wait a minute and try again.';
      if (error.status === 401) return 'Invalid credentials';
    }
    // Errors thrown in the app itself carry a readable message.
    return error instanceof Error && error.message ? error.message : 'Sign in failed';
  }
}
