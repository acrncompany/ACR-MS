import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';
import { AppConfigService } from '../config/app-config.service';

/** The server's active password policy (env PASSWORD_POLICY: strict, or relaxed for testing). */
export interface PasswordPolicy {
  mode: 'strict' | 'relaxed';
  minLength: number;
  maxLength: number;
  /** One line for the field hint, e.g. "12+ characters: upper, lower, digit, symbol". */
  hint: string;
}

/** Until the server answers (or when it cannot be reached): the strict rules. */
const STRICT: PasswordPolicy = {
  mode: 'strict',
  minLength: 12,
  maxLength: 128,
  hint: '12+ characters: upper, lower, digit, symbol',
};

/**
 * Shared by BOTH apps: reads `<api.baseUrl>/auth/password-policy` (public), so the tenant app
 * and the platform app show the same rules the server enforces. The checks here only help the
 * user; the server decides.
 */
@Injectable({ providedIn: 'root' })
export class PasswordPolicyService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(AppConfigService);
  private readonly state = signal<PasswordPolicy>(STRICT);
  private requested = false;

  /** The current policy (strict until loaded). Calling it starts the one load. */
  readonly policy = () => {
    this.load();
    return this.state();
  };

  /** Minimum length of the active policy; reads the policy at validation time. */
  readonly minLengthValidator: ValidatorFn = (control: AbstractControl): ValidationErrors | null => {
    const value = String(control.value ?? '');
    const min = this.policy().minLength;
    return value && value.length < min
      ? { minlength: { requiredLength: min, actualLength: value.length } }
      : null;
  };

  private load(): void {
    if (this.requested) return;
    this.requested = true;
    this.http
      .get<PasswordPolicy>(`${this.config.config.api.baseUrl}/auth/password-policy`)
      // On an error the strict rules stay (no retry loop); the server still decides.
      .subscribe({ next: (policy) => this.state.set(policy), error: () => undefined });
  }
}
