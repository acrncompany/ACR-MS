import { FormBuilder, FormControl, FormGroup, Validators } from '@angular/forms';
import { dateToIso, isoToDate } from '../../../../../../src/app/shared/utils/date-picker';
import { TenantSettings } from '../domain/tenant.models';

const optional = (value: string): string | null => (value.trim() ? value.trim() : null);
const optionalNumber = (value: number | null): number | null =>
  value === null || Number.isNaN(value) ? null : value;

export type SettingsForm = FormGroup<{
  name: FormControl<string>;
  legalName: FormControl<string>;
  employeeCodePrefix: FormControl<string>;
  timeZone: FormControl<string>;
  dateFormat: FormControl<string>;
  fyStartMonth: FormControl<number>;
  addressLine1: FormControl<string>;
  addressLine2: FormControl<string>;
  city: FormControl<string>;
  state: FormControl<string>;
  postalCode: FormControl<string>;
  pan: FormControl<string>;
  gstin: FormControl<string>;
  planId: FormControl<string>;
  trialEndsAt: FormControl<Date | null>;
  billingName: FormControl<string>;
  billingEmail: FormControl<string>;
  billingPhone: FormControl<string>;
  maxUsers: FormControl<number | null>;
  maxBranches: FormControl<number | null>;
  maxStorageMb: FormControl<number | null>;
  enabledModules: FormControl<string[]>;
  passwordMinLength: FormControl<number | null>;
  primaryColor: FormControl<string>;
  idleTimeoutMinutes: FormControl<number | null>;
  defaultLocale: FormControl<string>;
}>;

/** The tenant settings form (create and edit share it). Same rules as the server DTO. */
export function buildSettingsForm(fb: FormBuilder): SettingsForm {
  const n = fb.nonNullable;
  return n.group({
    name: n.control('', [Validators.required, Validators.maxLength(120)]),
    legalName: n.control('', [Validators.required, Validators.maxLength(200)]),
    employeeCodePrefix: n.control('ACR', [
      Validators.required,
      Validators.pattern(/^[A-Za-z0-9]{2,10}$/),
    ]),
    timeZone: n.control('', Validators.required),
    dateFormat: n.control('dd/MM/yyyy', Validators.required),
    fyStartMonth: n.control(4, [Validators.required, Validators.min(1), Validators.max(12)]),
    addressLine1: n.control('', Validators.maxLength(200)),
    addressLine2: n.control('', Validators.maxLength(200)),
    city: n.control('', Validators.maxLength(100)),
    state: n.control('', Validators.maxLength(100)),
    postalCode: n.control('', Validators.maxLength(20)),
    pan: n.control('', Validators.pattern(/^[A-Za-z0-9]{0,20}$/)),
    gstin: n.control('', Validators.pattern(/^[A-Za-z0-9]{0,20}$/)),
    planId: n.control(''),
    trialEndsAt: fb.control<Date | null>(null),
    billingName: n.control('', Validators.maxLength(120)),
    billingEmail: n.control('', Validators.email),
    billingPhone: n.control('', Validators.maxLength(30)),
    maxUsers: fb.control<number | null>(null, Validators.min(1)),
    maxBranches: fb.control<number | null>(null, Validators.min(1)),
    maxStorageMb: fb.control<number | null>(null, Validators.min(1)),
    enabledModules: n.control<string[]>([], Validators.required),
    passwordMinLength: fb.control<number | null>(null, Validators.min(12)),
    primaryColor: n.control('', Validators.pattern(/^(#[0-9a-fA-F]{6})?$/)),
    idleTimeoutMinutes: fb.control<number | null>(null, [Validators.min(1), Validators.max(1440)]),
    defaultLocale: n.control('en-IN', [
      Validators.required,
      Validators.pattern(/^[a-z]{2,3}(-[A-Z]{2})?$/),
    ]),
  }) as SettingsForm;
}

export function fillSettingsForm(form: SettingsForm, s: TenantSettings): void {
  form.reset({
    name: s.name,
    legalName: s.legalName,
    employeeCodePrefix: s.employeeCodePrefix,
    timeZone: s.timeZone,
    dateFormat: s.dateFormat,
    fyStartMonth: s.fyStartMonth,
    addressLine1: s.addressLine1 ?? '',
    addressLine2: s.addressLine2 ?? '',
    city: s.city ?? '',
    state: s.state ?? '',
    postalCode: s.postalCode ?? '',
    pan: s.pan ?? '',
    gstin: s.gstin ?? '',
    planId: s.planId ?? '',
    trialEndsAt: isoToDate(s.trialEndsAt),
    billingName: s.billingName ?? '',
    billingEmail: s.billingEmail ?? '',
    billingPhone: s.billingPhone ?? '',
    maxUsers: s.maxUsers,
    maxBranches: s.maxBranches,
    maxStorageMb: s.maxStorageMb,
    enabledModules: s.enabledModules,
    passwordMinLength: s.passwordRules.minLength ?? null,
    primaryColor: s.primaryColor ?? '',
    idleTimeoutMinutes: s.idleTimeoutMinutes,
    defaultLocale: s.defaultLocale,
  });
}

/** The form value as the API's settings (trial end = end of that UTC day). */
export function settingsFromForm(form: SettingsForm): TenantSettings {
  const v = form.getRawValue();
  const trialDay = dateToIso(v.trialEndsAt);
  return {
    name: v.name.trim(),
    legalName: v.legalName.trim(),
    employeeCodePrefix: v.employeeCodePrefix.trim().toUpperCase(),
    timeZone: v.timeZone,
    dateFormat: v.dateFormat,
    fyStartMonth: Number(v.fyStartMonth),
    addressLine1: optional(v.addressLine1),
    addressLine2: optional(v.addressLine2),
    city: optional(v.city),
    state: optional(v.state),
    postalCode: optional(v.postalCode),
    pan: optional(v.pan.toUpperCase()),
    gstin: optional(v.gstin.toUpperCase()),
    planId: v.planId || null,
    trialEndsAt: trialDay ? `${trialDay}T23:59:59.000Z` : null,
    billingName: optional(v.billingName),
    billingEmail: optional(v.billingEmail),
    billingPhone: optional(v.billingPhone),
    maxUsers: optionalNumber(v.maxUsers),
    maxBranches: optionalNumber(v.maxBranches),
    maxStorageMb: optionalNumber(v.maxStorageMb),
    enabledModules: v.enabledModules,
    passwordRules: v.passwordMinLength ? { minLength: Number(v.passwordMinLength) } : {},
    primaryColor: optional(v.primaryColor),
    idleTimeoutMinutes: optionalNumber(v.idleTimeoutMinutes),
    defaultLocale: v.defaultLocale.trim(),
  };
}
