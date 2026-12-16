import { ChangeDetectionStrategy, Component, effect, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_FORM_FIELD_DEFAULT_OPTIONS } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { toApiError } from '../../../../../../src/app/core/http/api-error';
import { provideDayFirstDatepicker } from '../../../../../../src/app/shared/utils/date-picker';
import { PlatformReferenceData } from '../domain/tenant.models';
import { TenantsRepository } from '../domain/tenants.repository';
import { TenantDetailStore } from './tenant-detail.store';
import { TenantSettingsFields } from './tenant-settings-fields';
import { buildSettingsForm, fillSettingsForm, settingsFromForm } from './tenant-settings-form';

/**
 * Edits the tenant's settings with the version it loaded (optimistic lock): when someone else saved
 * in between the server answers 409 STALE_TENANT and nothing is written; reload and redo.
 */
@Component({
  selector: 'app-tenant-settings-page',
  imports: [MatButtonModule, MatIconModule, ReactiveFormsModule, TenantSettingsFields],
  providers: [
    provideDayFirstDatepicker(),
    { provide: MAT_FORM_FIELD_DEFAULT_OPTIONS, useValue: { subscriptSizing: 'dynamic' } },
  ],
  template: `
    @if (stale()) {
      <div class="problems" role="alert">
        <strong>Someone else changed this tenant since you opened it.</strong> Nothing was saved.
        Reload to see their changes, then make yours again.
        <div>
          <button mat-flat-button type="button" (click)="reload()">
            <mat-icon>refresh</mat-icon> Reload
          </button>
        </div>
      </div>
    }
    @if (problems().length) {
      <div class="problems" role="alert">
        <ul>
          @for (problem of problems(); track problem) {
            <li>{{ problem }}</li>
          }
        </ul>
      </div>
    }
    @if (saved()) {
      <p class="hint" role="status">Saved (version {{ store.detail()?.version }}).</p>
    }
    @if (reference(); as ref) {
      <form class="form" [formGroup]="form" (ngSubmit)="save()" novalidate>
        <app-tenant-settings-fields
          [form]="form"
          [reference]="ref"
          [prefixLocked]="!!store.detail()?.employeeCodePrefixLocked"
        />
        <div>
          <button mat-flat-button type="submit" [disabled]="saving() || stale()">
            <mat-icon>save</mat-icon> Save settings
          </button>
        </div>
      </form>
    }
  `,
  host: { class: 'form-page' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TenantSettingsPage {
  protected readonly store = inject(TenantDetailStore);
  private readonly repo = inject(TenantsRepository);
  protected readonly form = buildSettingsForm(inject(FormBuilder));
  protected readonly reference = signal<PlatformReferenceData | null>(null);
  protected readonly saving = signal(false);
  protected readonly saved = signal(false);
  protected readonly stale = signal(false);
  protected readonly problems = signal<string[]>([]);
  /** The version the form was filled from: sent back with the save. */
  private version = 0;

  constructor() {
    this.repo.referenceData().subscribe({
      next: (ref) => this.reference.set(ref),
      error: (e: unknown) => this.problems.set([toApiError(e).message]),
    });
    effect(() => {
      const detail = this.store.detail();
      if (!detail || detail.version === this.version) return;
      this.version = detail.version;
      fillSettingsForm(this.form, detail);
      const prefix = this.form.controls.employeeCodePrefix;
      if (detail.employeeCodePrefixLocked) prefix.disable();
      else prefix.enable();
    });
  }

  protected save(): void {
    this.form.markAllAsTouched();
    const detail = this.store.detail();
    if (!detail || this.form.invalid || this.saving()) {
      if (this.form.invalid) this.problems.set(['Check the highlighted fields.']);
      return;
    }
    this.saving.set(true);
    this.saved.set(false);
    this.problems.set([]);
    this.repo.update(detail.id, this.version, settingsFromForm(this.form)).subscribe({
      next: (updated) => {
        this.saving.set(false);
        this.saved.set(true);
        this.store.set(updated);
      },
      error: (e: unknown) => {
        this.saving.set(false);
        const error = toApiError(e);
        if (error.code === 'STALE_TENANT') {
          this.stale.set(true);
          return;
        }
        const fields = Object.entries(error.fields).map(([p, m]) => `${p}: ${m}`);
        this.problems.set(fields.length ? fields : [error.message]);
      },
    });
  }

  protected reload(): void {
    this.stale.set(false);
    this.saved.set(false);
    this.version = 0;
    this.store.reload();
  }
}
