import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MAT_FORM_FIELD_DEFAULT_OPTIONS, MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatRadioModule } from '@angular/material/radio';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { toApiError } from '../../../../../../src/app/core/http/api-error';
import { FormActions } from '../../../../../../src/app/shared/components/form-actions/form-actions';
import { PageHeader } from '../../../../../../src/app/shared/components/page-header/page-header';
import { provideDayFirstDatepicker } from '../../../../../../src/app/shared/utils/date-picker';
import { CreatedTenant, PlatformReferenceData } from '../domain/tenant.models';
import { TenantsRepository } from '../domain/tenants.repository';
import { InviteLinkPanel } from './invite-link-panel';
import { TenantSettingsFields } from './tenant-settings-fields';
import { buildSettingsForm, settingsFromForm } from './tenant-settings-form';

const optional = (value: string): string | null => (value.trim() ? value.trim() : null);

/**
 * Creates a tenant (one server transaction: tenant, defaults, roles, org chart, company, first
 * branch, owner without password, invite). Afterwards the owner's invite link is shown ONCE.
 */
@Component({
  selector: 'app-tenant-create-page',
  imports: [
    FormActions,
    InviteLinkPanel,
    PageHeader,
    ReactiveFormsModule,
    RouterLink,
    TenantSettingsFields,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatRadioModule,
    MatSelectModule,
  ],
  providers: [
    provideDayFirstDatepicker(),
    { provide: MAT_FORM_FIELD_DEFAULT_OPTIONS, useValue: { subscriptSizing: 'dynamic' } },
  ],
  templateUrl: './tenant-create-page.html',
  host: { class: 'form-page' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TenantCreatePage {
  private readonly repo = inject(TenantsRepository);
  private readonly fb = inject(FormBuilder);

  protected readonly reference = signal<PlatformReferenceData | null>(null);
  protected readonly loadError = signal<string | null>(null);
  protected readonly saving = signal(false);
  protected readonly problems = signal<string[]>([]);
  protected readonly firmCodeProblem = signal<string | null>(null);
  protected readonly created = signal<CreatedTenant | null>(null);

  protected readonly settings = buildSettingsForm(this.fb);
  protected readonly form = this.fb.nonNullable.group({
    firmCode: ['', [Validators.required, Validators.pattern(/^[A-Za-z0-9]{3,12}$/)]],
    status: this.fb.nonNullable.control<'TRIAL' | 'ACTIVE'>('ACTIVE'),
    countryCode: ['', Validators.required],
    currencyCode: ['', Validators.required],
    clientPrefix: ['', Validators.pattern(/^[A-Za-z0-9_-]{0,10}$/)],
    ownerName: ['', [Validators.required, Validators.maxLength(120)]],
    ownerUsername: ['', [Validators.required, Validators.pattern(/^[A-Za-z0-9._@-]{3,64}$/)]],
    ownerEmail: ['', Validators.email],
    ownerPhone: ['', Validators.maxLength(30)],
    branchCode: ['MAIN', [Validators.required, Validators.pattern(/^[A-Za-z0-9_-]{1,20}$/)]],
    branchName: ['', [Validators.required, Validators.maxLength(120)]],
    branchAddress1: [''],
    branchAddress2: [''],
    branchPostalCode: [''],
  });

  constructor() {
    this.repo.referenceData().subscribe({
      next: (reference) => {
        this.reference.set(reference);
        const first = reference.countries[0];
        if (first) this.chooseCountry(first.isoCode);
        this.settings.controls.enabledModules.setValue([...reference.modules]);
      },
      error: (e: unknown) => this.loadError.set(toApiError(e).message),
    });
    this.form.controls.countryCode.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((code) => this.chooseCountry(code, false));
  }

  /** The country brings its currency and time zone (both can still be changed). */
  protected chooseCountry(isoCode: string, setControl = true): void {
    const country = this.reference()?.countries.find((c) => c.isoCode === isoCode);
    if (!country) return;
    if (setControl) this.form.controls.countryCode.setValue(isoCode, { emitEvent: false });
    this.form.controls.currencyCode.setValue(country.currencyCode);
    this.settings.controls.timeZone.setValue(country.defaultTimezone);
  }

  protected checkFirmCode(): void {
    const code = this.form.controls.firmCode.value.trim().toUpperCase();
    this.firmCodeProblem.set(null);
    if (!code || this.form.controls.firmCode.invalid) return;
    this.repo.firmCodeAvailable(code).subscribe({
      next: (r) =>
        this.firmCodeProblem.set(
          r.available ? null : (r.problems[0] ?? 'This Firm ID is already taken'),
        ),
      error: () => undefined,
    });
  }

  protected save(): void {
    this.form.markAllAsTouched();
    this.settings.markAllAsTouched();
    if (this.form.invalid || this.settings.invalid || this.saving()) {
      this.problems.set(['Check the highlighted fields.']);
      return;
    }
    const v = this.form.getRawValue();
    const settings = settingsFromForm(this.settings);
    if (v.status === 'TRIAL' && !settings.trialEndsAt) {
      this.problems.set(['A trial tenant needs a trial end date (Company card).']);
      return;
    }
    this.saving.set(true);
    this.problems.set([]);
    this.repo
      .create({
        ...settings,
        firmCode: v.firmCode.trim().toUpperCase(),
        status: v.status,
        countryCode: v.countryCode,
        currencyCode: v.currencyCode,
        codePrefixes: { client: optional(v.clientPrefix.toUpperCase()) },
        branch: {
          code: v.branchCode.trim().toUpperCase(),
          name: v.branchName.trim(),
          addressLine1: optional(v.branchAddress1),
          addressLine2: optional(v.branchAddress2),
          postalCode: optional(v.branchPostalCode),
        },
        owner: {
          name: v.ownerName.trim(),
          username: v.ownerUsername.trim().toLowerCase(),
          email: optional(v.ownerEmail.toLowerCase()),
          phone: optional(v.ownerPhone),
        },
      })
      .subscribe({
        next: (created) => {
          this.saving.set(false);
          this.created.set(created);
        },
        error: (e: unknown) => {
          this.saving.set(false);
          const error = toApiError(e);
          const fields = Object.entries(error.fields).map(([path, message]) => `${path}: ${message}`);
          this.problems.set(fields.length ? fields : [error.message]);
        },
      });
  }
}
