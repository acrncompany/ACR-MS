import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { PlatformReferenceData } from '../domain/tenant.models';
import { SettingsForm } from './tenant-settings-form';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/**
 * The tenant settings cards (company, locale, address, billing, limits, modules), shared by the
 * create page and the settings tab so the two never drift apart. Uses the global form-page
 * classes (`.card`, `.grid`, `.span-2`, `.span-3`, `.hint`).
 */
@Component({
  selector: 'app-tenant-settings-fields',
  imports: [
    ReactiveFormsModule,
    MatCardModule,
    MatCheckboxModule,
    MatDatepickerModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
  ],
  template: `
    <ng-container [formGroup]="form()">
      <mat-card appearance="outlined" class="card">
        <h2>Company</h2>
        <p class="hint">
          @if (!showPeoplePrefix()) {
            New firms start with the default People code prefix.
          } @else if (prefixLocked()) {
            The people code prefix is locked: people codes were issued.
          } @else {
            The people code prefix starts the People series (ACR gives ACR-0001).
          }
          A trial tenant needs a trial end date.
        </p>
        <div class="grid">
          <mat-form-field appearance="outline" class="span-2">
            <mat-label>Name</mat-label>
            <input matInput formControlName="name" autocomplete="off" />
            @if (form().controls.name.invalid) {
              <mat-error>Name is required</mat-error>
            }
          </mat-form-field>
          @if (showPeoplePrefix()) {
            <mat-form-field appearance="outline">
              <mat-label>People code prefix</mat-label>
              <input matInput formControlName="employeeCodePrefix" autocomplete="off" />
              @if (form().controls.employeeCodePrefix.invalid) {
                <mat-error>2 to 10 letters or digits</mat-error>
              }
            </mat-form-field>
          }
          <mat-form-field appearance="outline" class="span-2">
            <mat-label>Legal name</mat-label>
            <input matInput formControlName="legalName" autocomplete="off" />
            @if (form().controls.legalName.invalid) {
              <mat-error>Legal name is required</mat-error>
            }
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Plan</mat-label>
            <mat-select formControlName="planId">
              <mat-option value="">No plan</mat-option>
              @for (plan of reference().plans; track plan.id) {
                <mat-option [value]="plan.id">{{ plan.name }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>PAN</mat-label>
            <input matInput formControlName="pan" autocomplete="off" />
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>GSTIN</mat-label>
            <input matInput formControlName="gstin" autocomplete="off" />
          </mat-form-field>
          <mat-form-field appearance="outline" floatLabel="always">
            <mat-label>Trial ends</mat-label>
            <input matInput [matDatepicker]="trialEnd" formControlName="trialEndsAt" />
            <mat-datepicker-toggle matIconSuffix [for]="trialEnd" />
            <mat-datepicker #trialEnd />
          </mat-form-field>
        </div>
      </mat-card>

      <mat-card appearance="outlined" class="card">
        <h2>Address</h2>
        <div class="grid">
          <mat-form-field appearance="outline" class="span-2">
            <mat-label>Address line 1</mat-label>
            <input matInput formControlName="addressLine1" autocomplete="off" />
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Address line 2</mat-label>
            <input matInput formControlName="addressLine2" autocomplete="off" />
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>City</mat-label>
            <input matInput formControlName="city" autocomplete="off" />
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>State</mat-label>
            <input matInput formControlName="state" autocomplete="off" />
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Postal code</mat-label>
            <input matInput formControlName="postalCode" autocomplete="off" />
          </mat-form-field>
        </div>
      </mat-card>

      @if (showLocale()) {
        <mat-card appearance="outlined" class="card">
          <h2>Locale and sessions</h2>
          <p class="hint">
            Empty idle sign-out: no idle sign-out. Empty minimum password length: the default (12).
          </p>
          <div class="grid">
            <mat-form-field appearance="outline">
              <mat-label>Time zone</mat-label>
              <mat-select formControlName="timeZone">
                @for (zone of timeZones(); track zone) {
                  <mat-option [value]="zone">{{ zone }}</mat-option>
                }
              </mat-select>
              @if (form().controls.timeZone.invalid) {
                <mat-error>Choose a time zone</mat-error>
              }
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Date format</mat-label>
              <mat-select formControlName="dateFormat">
                @for (format of reference().dateFormats; track format) {
                  <mat-option [value]="format">{{ format }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Financial year starts</mat-label>
              <mat-select formControlName="fyStartMonth">
                @for (month of months; track month; let i = $index) {
                  <mat-option [value]="i + 1">{{ month }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Default locale</mat-label>
              <input matInput formControlName="defaultLocale" autocomplete="off" />
              @if (form().controls.defaultLocale.invalid) {
                <mat-error>Like en or en-IN</mat-error>
              }
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Idle sign-out (minutes)</mat-label>
              <input matInput type="number" formControlName="idleTimeoutMinutes" />
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Minimum password length</mat-label>
              <input matInput type="number" formControlName="passwordMinLength" />
            </mat-form-field>
          </div>
        </mat-card>
      }

      @if (showBilling()) {
        <mat-card appearance="outlined" class="card">
          <h2>Billing and limits</h2>
          <div class="grid">
            <mat-form-field appearance="outline">
              <mat-label>Billing name</mat-label>
              <input matInput formControlName="billingName" autocomplete="off" />
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Billing email</mat-label>
              <input matInput type="email" formControlName="billingEmail" autocomplete="off" />
              @if (form().controls.billingEmail.invalid) {
                <mat-error>Not a valid email</mat-error>
              }
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Billing phone</mat-label>
              <input matInput formControlName="billingPhone" autocomplete="off" />
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Max users</mat-label>
              <input matInput type="number" formControlName="maxUsers" />
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Max branches</mat-label>
              <input matInput type="number" formControlName="maxBranches" />
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Max storage (MB)</mat-label>
              <input matInput type="number" formControlName="maxStorageMb" />
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Primary colour</mat-label>
              <input matInput formControlName="primaryColor" placeholder="#0b6e4f" />
              @if (form().controls.primaryColor.invalid) {
                <mat-error>#RRGGBB</mat-error>
              }
            </mat-form-field>
          </div>
          <p class="hint">
            Limits, modules and the password rule are stored; enforcement comes later.
          </p>
        </mat-card>
      }

      <mat-card appearance="outlined" class="card">
        <h2>Modules</h2>
        <mat-form-field appearance="outline" class="span-3">
          <mat-label>Enabled modules</mat-label>
          <mat-select formControlName="enabledModules" multiple>
            @for (module of reference().modules; track module) {
              <mat-option [value]="module">{{ module }}</mat-option>
            }
          </mat-select>
          @if (form().controls.enabledModules.invalid) {
            <mat-error>Enable at least one module</mat-error>
          }
        </mat-form-field>
      </mat-card>
    </ng-container>
  `,
  host: { style: 'display: contents' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TenantSettingsFields {
  readonly form = input.required<SettingsForm>();
  readonly reference = input.required<PlatformReferenceData>();
  readonly prefixLocked = input(false);
  /** The create page hides "Billing and limits" (left empty); the settings tab shows it. */
  readonly showBilling = input(true);
  /** The create page hides the People code prefix (the form's default is sent); settings shows it. */
  readonly showPeoplePrefix = input(true);
  /**
   * The create page hides "Locale and sessions": the time zone follows the country, the rest keep
   * the form's defaults (dd/MM/yyyy, April, en-IN, no idle sign-out, default password length).
   */
  readonly showLocale = input(true);
  protected readonly months = MONTHS;

  /**
   * The server lists the zones its ICU knows, which may use an older alias (Asia/Calcutta) than the
   * saved value (Asia/Kolkata): the saved value is always offered, so the select never shows empty.
   */
  protected timeZones(): string[] {
    const zones = this.reference().timeZones;
    const current = this.form().controls.timeZone.value;
    return current && !zones.includes(current) ? [current, ...zones] : zones;
  }
}
