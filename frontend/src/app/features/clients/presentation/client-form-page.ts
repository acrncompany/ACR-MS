import { FormActions } from '../../../shared/components/form-actions/form-actions';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { DateMask } from '../../../shared/utils/date-mask.directive';
import { MAT_FORM_FIELD_DEFAULT_OPTIONS, MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatRadioModule } from '@angular/material/radio';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router } from '@angular/router';
import { toApiError } from '../../../core/http/api-error';
import { PageHeader } from '../../../shared/components/page-header/page-header';
import { dateToIso, isoToDate, provideDayFirstDatepicker } from '../../../shared/utils/date-picker';
import {
  Client,
  ClientInput,
  ClientReferenceData,
  ClientType,
  Director,
} from '../domain/client.models';
import { ClientRepository } from '../domain/client.repository';
import { ClientTypeIcon } from './client-type-icon';

const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PHONE = /^[0-9+\-\s]{8,15}$/;
/** CIN (21 characters), LLPIN (AAA-1234) or ICAI Firm Registration Number (6 digits, a letter). */
const CIN_FRN = /^([LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}|[A-Z]{3}-[0-9]{4}|[0-9]{6}[A-Z]?)$/;

/** GSTIN characters 3 to 12 are the PAN of the taxpayer. */
function gstinMatchesPan(group: AbstractControl): ValidationErrors | null {
  const pan = String(group.get('pan')?.value ?? '').toUpperCase();
  const gstin = String(group.get('gstin')?.value ?? '').toUpperCase();
  return pan && gstin.length === 15 && gstin.slice(2, 12) !== pan ? { gstinPan: true } : null;
}

let rowSeed = 0;

function directorGroup(fb: NonNullableFormBuilder, d?: Director) {
  return fb.group({
    id: [d?.id ?? `d-${++rowSeed}-${Date.now().toString(36)}`],
    name: [d?.name ?? '', [Validators.required, Validators.pattern(/\S/)]],
    designation: [d?.designation ?? ''],
    mobile: [d?.mobile ?? '', Validators.pattern(PHONE)],
    email: [d?.email ?? '', Validators.email],
  });
}

/** Create (`/masters/clients/new`) and edit (`/masters/clients/:id/edit`) of a client master. */
@Component({
  selector: 'app-client-form-page',
  imports: [
    FormActions,
    ClientTypeIcon,
    ReactiveFormsModule,
    MatButtonModule,
    MatCardModule,
    MatCheckboxModule,
    MatDatepickerModule,
    DateMask,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatRadioModule,
    MatSelectModule,
    PageHeader,
  ],
  providers: [
    provideDayFirstDatepicker(),
    // No reserved space under each field for hints and errors: tighter rows.
    { provide: MAT_FORM_FIELD_DEFAULT_OPTIONS, useValue: { subscriptSizing: 'dynamic' } },
  ],
  templateUrl: './client-form-page.html',
  styleUrl: './client-form-page.scss',
  host: { class: 'form-page' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientFormPage {
  /** Route parameter; absent when creating. */
  readonly id = input<string>();

  private readonly repo = inject(ClientRepository);
  private readonly router = inject(Router);
  private readonly snackBar = inject(MatSnackBar);
  private readonly fb = inject(FormBuilder).nonNullable;

  protected readonly reference = signal<ClientReferenceData>({
    organisationTypes: [],
    laws: [],
  });
  /** Chosen before the form; fixed once the client exists. */
  protected readonly clientType = signal<ClientType>('corporate');
  protected readonly existing = signal<Client | null>(null);
  protected readonly saving = signal(false);
  protected readonly loadError = signal<string | null>(null);
  /** Problems the SERVER found (it validates everything again), shown above the form. */
  protected readonly serverProblems = signal<string[]>([]);
  protected readonly selectedLaws = signal<string[]>([]);
  protected readonly form = this.fb.group(
    {
      name: ['', [Validators.required, Validators.pattern(/\S/)]],
      organisationType: ['', Validators.required],
      cinFrn: ['', Validators.pattern(CIN_FRN)],
      incorporationDate: this.fb.control<Date | null>(null),
      pan: ['', [Validators.required, Validators.pattern(PAN)]],
      gstin: ['', Validators.pattern(GSTIN)],
      email: ['', Validators.email],
      phone: ['', [Validators.required, Validators.pattern(PHONE)]],
      city: ['', Validators.required],
      district: ['', Validators.required],
      pinCode: this.fb.control<number | null>(null, [
        Validators.required,
        Validators.min(1000),
        Validators.max(999999999),
      ]),
      state: ['', Validators.required],
      country: ['', Validators.required],
      landmark: [''],
      dateOfBirth: this.fb.control<Date | null>(null),
      directors: this.fb.array<ReturnType<typeof directorGroup>>([]),
    },
    { validators: gstinMatchesPan },
  );

  protected get directors() {
    return this.form.controls.directors;
  }

  protected readonly title = computed(() =>
    this.existing() ? `Edit ${this.existing()?.name}` : 'New Client',
  );
  protected readonly badge = computed(() => this.existing()?.clientCode ?? '');
  protected readonly backLink = computed(() =>
    this.existing() ? ['/masters/clients', this.existing()?.id] : ['/masters/clients'],
  );

  constructor() {
    this.repo.referenceData().subscribe((r) => this.reference.set(r));
    effect(() => {
      const id = this.id();
      untracked(() => {
        if (id) {
          this.load(id);
          return;
        }
        // No code preview: the server issues the code when the client is saved.
        this.setType(this.clientType());
      });
    });
  }

  /** Individual or corporate: corporate-only fields are required/validated only when shown. */
  protected setType(type: ClientType): void {
    this.clientType.set(type);
    const org = this.form.controls.organisationType;
    if (type === 'corporate') {
      org.setValidators(Validators.required);
      // A new corporate client starts with one contact row.
      if (!this.existing() && !this.directors.length) this.addDirector();
    } else {
      org.clearValidators();
      this.form.patchValue({
        organisationType: '',
        cinFrn: '',
        incorporationDate: null,
        gstin: '',
      });
      this.directors.clear();
    }
    org.updateValueAndValidity();
  }

  protected addDirector(director?: Director): void {
    this.directors.push(directorGroup(this.fb, director));
  }

  protected removeDirector(index: number): void {
    this.directors.removeAt(index);
  }

  private load(id: string): void {
    this.repo.get(id).subscribe({
      next: (client) => this.fill(client),
      error: (e: unknown) => this.loadError.set(toApiError(e).message),
    });
  }

  private fill(client: Client): void {
    this.existing.set(client);
    this.setType(client.clientType);
    this.directors.clear();
    client.directors.forEach((d) => this.addDirector(d));
    this.selectedLaws.set([...client.lawKeys]);
    this.form.patchValue({
      name: client.name,
      organisationType: client.organisationType,
      cinFrn: client.cinFrn,
      incorporationDate: isoToDate(client.incorporationDate),
      pan: client.pan,
      gstin: client.gstin,
      email: client.email,
      phone: client.phone,
      city: client.city,
      district: client.district,
      pinCode: client.pinCode,
      state: client.state,
      country: client.country,
      landmark: client.landmark,
      dateOfBirth: isoToDate(client.dateOfBirth),
    });
  }

  protected lawChecked(key: string): boolean {
    return this.selectedLaws().includes(key);
  }

  protected toggleLaw(key: string, checked: boolean): void {
    this.selectedLaws.update((list) =>
      checked ? [...new Set([...list, key])] : list.filter((k) => k !== key),
    );
  }

  private finish(client: Client, message: string): void {
    this.snackBar.open(message, 'OK', { duration: 5000 });
    void this.router.navigate(['/masters/clients', client.id]);
  }

  protected save(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.saving()) return;
    const v = this.form.getRawValue();
    const corporate = this.clientType() === 'corporate';
    const input: ClientInput = {
      clientType: this.clientType(),
      name: v.name.trim(),
      dateOfBirth: corporate ? '' : dateToIso(v.dateOfBirth),
      organisationType: corporate ? v.organisationType : '',
      cinFrn: corporate ? v.cinFrn.trim().toUpperCase() : '',
      incorporationDate: corporate ? dateToIso(v.incorporationDate) : '',
      pan: v.pan.trim().toUpperCase(),
      gstin: corporate ? v.gstin.trim().toUpperCase() : '',
      email: v.email.trim(),
      phone: v.phone.trim(),
      city: v.city.trim(),
      district: v.district.trim(),
      pinCode: v.pinCode,
      state: v.state.trim(),
      country: v.country.trim(),
      landmark: v.landmark.trim(),
      services: this.existing()?.services ?? [],
      lawKeys: this.reference()
        .laws.map((l) => l.key)
        .filter((k) => this.selectedLaws().includes(k)),
      directors: (corporate ? v.directors : []).map((d) => ({
        id: d.id,
        name: d.name.trim(),
        designation: d.designation.trim(),
        mobile: d.mobile.trim(),
        email: d.email.trim(),
      })),
    };
    this.saving.set(true);
    const id = this.id();
    const request = id ? this.repo.update(id, input) : this.repo.create(input);
    request.subscribe({
      next: (client) => {
        if (id) {
          this.finish(client, 'Client saved');
          return;
        }
        this.finish(client, `Client ${client.clientCode} created`);
      },
      error: (e: unknown) => {
        this.saving.set(false);
        const problem = toApiError(e);
        // Mark the fields the server rejected, and list every message.
        const messages = Object.entries(problem.fields).map(
          ([path, message]) => `${path}: ${message}`,
        );
        for (const path of Object.keys(problem.fields)) {
          this.form.get(path)?.setErrors({ server: problem.fields[path] });
        }
        this.serverProblems.set(messages.length ? messages : [problem.message]);
        this.snackBar.open(problem.message, 'OK', { duration: 6000 });
      },
    });
  }
}
