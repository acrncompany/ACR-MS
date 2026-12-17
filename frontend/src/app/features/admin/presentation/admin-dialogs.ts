import { DialogActions } from '../../../shared/components/dialog-actions/dialog-actions';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { DateMask } from '../../../shared/utils/date-mask.directive';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { PasswordPolicyService } from '../../../core/http/password-policy.service';
import { ConfirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog';
import { dateToIso, isoToDate, provideDayFirstDatepicker } from '../../../shared/utils/date-picker';
import {
  AssignableStaff,
  Department,
  LINKABLE_PEOPLE_KINDS,
  LinkablePeople,
  LinkablePeopleKind,
  NewStaffInput,
  Position,
  Role,
  StaffMember,
} from '../domain/admin.models';
import { DepartmentInput, PositionInput } from '../domain/organization.repository';

export { ConfirmDialog };
export type { ConfirmDialogData } from '../../../shared/components/confirm-dialog/confirm-dialog';

/** Capital letters in groups joined by "_" or "-"; no digits, so a code never carries a level. */
const CODE = /^[A-Z]+([_-][A-Z]+)*$/;
const PHONE = /^[0-9+\-\s]{8,15}$/;
/** Same rule as the server (stored lower case): letters, digits, . _ - @, 3 to 64. */
const USERNAME = /^\s*[A-Za-z0-9._@-]{3,64}\s*$/;

/** The CEO's short designation labels. Display only; never used for the hierarchy. */
const DESIGNATIONS = [
  { code: 'TM', label: 'Team Member' },
  { code: 'TL', label: 'Team Leader' },
  { code: 'TD', label: 'Team Director' },
  { code: 'AD', label: 'Admin' },
  { code: 'GM', label: 'General Manager' },
  { code: 'P1', label: 'Partner' },
] as const;

/** Position label with the CEO's display code, e.g. "Finance Officer (TL)". */
export function positionLabel(p: Pick<Position, 'title' | 'designationCode'>): string {
  return p.designationCode ? `${p.title} (${p.designationCode})` : p.title;
}

// ---------------------------------------------------------------- department

export interface DepartmentDialogData {
  title: string;
  department?: Department;
}

export interface DepartmentDialogResult {
  /** Present only when creating: the code is permanent afterwards. */
  code: string | null;
  input: DepartmentInput;
}

@Component({
  selector: 'app-department-dialog',
  imports: [
    DialogActions,
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
  ],
  template: `
    <h2 mat-dialog-title>{{ data.title }}</h2>
    <form [formGroup]="form" (ngSubmit)="save()">
      <mat-dialog-content class="fields">
        <mat-form-field appearance="outline">
          <mat-label>Department name</mat-label>
          <input matInput formControlName="name" cdkFocusInitial />
          @if (form.controls.name.invalid) {
            <mat-error>Required</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Department code</mat-label>
          <input matInput formControlName="code" autocomplete="off" />
          <mat-hint>
            @if (data.department) {
              Permanent: the code cannot be changed
            } @else {
              For example OPS or FIN_OPS. Capital letters, "_" or "-". Permanent once saved
            }
          </mat-hint>
          @if (form.controls.code.invalid) {
            <mat-error>Required: capital letters, "_" or "-" only, no numbers</mat-error>
          }
        </mat-form-field>
      </mat-dialog-content>
      <app-dialog-actions [disabled]="form.invalid" />
    </form>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DepartmentDialog {
  protected readonly data = inject<DepartmentDialogData>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<DepartmentDialog, DepartmentDialogResult>);
  protected readonly form = inject(FormBuilder).nonNullable.group({
    name: [this.data.department?.name ?? '', [Validators.required, Validators.pattern(/\S/)]],
    // The code names the department permanently: it is only editable when creating.
    code: [
      { value: this.data.department?.code ?? '', disabled: !!this.data.department },
      [Validators.required, Validators.pattern(CODE)],
    ],
  });

  protected save(): void {
    if (this.form.invalid) return;
    const value = this.form.getRawValue();
    this.ref.close({
      code: this.data.department ? null : value.code.trim().toUpperCase(),
      input: { name: value.name.trim(), parentId: this.data.department?.parentId ?? null },
    } satisfies DepartmentDialogResult);
  }
}

// ---------------------------------------------------------------- position

export interface PositionDialogData {
  title: string;
  departments: Department[];
  roles: Role[];
  positions: Position[];
  /** Existing position being edited; omitted when adding. */
  position?: Position;
  /** Default parent when adding a report. */
  parentId?: string | null;
  /** Ids that cannot be chosen as parent (the position itself and everything below it). */
  excludedParents?: string[];
}

export interface PositionDialogResult {
  /** Present only when creating: the code is permanent afterwards. */
  code: string | null;
  input: PositionInput;
}

@Component({
  selector: 'app-position-dialog',
  imports: [
    DialogActions,
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
  ],
  template: `
    <h2 mat-dialog-title>{{ data.title }}</h2>
    <form [formGroup]="form" (ngSubmit)="save()">
      <mat-dialog-content class="fields">
        <mat-form-field appearance="outline">
          <mat-label>Position title</mat-label>
          <input matInput formControlName="title" cdkFocusInitial />
          @if (form.controls.title.invalid) {
            <mat-error>Required</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Position code</mat-label>
          <input matInput formControlName="code" autocomplete="off" />
          <mat-hint>
            @if (data.position) {
              Permanent: names the role, cannot be changed
            } @else {
              Names the role, e.g. FIN_OFFICER. Capital letters, "_" or "-". Permanent once saved
            }
          </mat-hint>
          @if (form.controls.code.invalid) {
            <mat-error>Required: capital letters, "_" or "-" only, no numbers</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Designation label</mat-label>
          <mat-select formControlName="designationCode">
            <mat-option [value]="null">None</mat-option>
            @for (d of designations; track d.code) {
              <mat-option [value]="d.code">{{ d.code }} · {{ d.label }}</mat-option>
            }
          </mat-select>
          <mat-hint>Display only. The hierarchy comes from "Reports to"</mat-hint>
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Department</mat-label>
          <mat-select formControlName="departmentId">
            @for (d of data.departments; track d.id) {
              <mat-option [value]="d.id">{{ d.name }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Reports to</mat-label>
          <mat-select formControlName="parentId">
            <mat-option [value]="null">Nobody (top level)</mat-option>
            @for (p of parents; track p.id) {
              <mat-option [value]="p.id">{{ p.title }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Role (permissions)</mat-label>
          <mat-select formControlName="roleId">
            @for (r of data.roles; track r.id) {
              <mat-option [value]="r.id">{{ r.name }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
      </mat-dialog-content>
      <app-dialog-actions [disabled]="form.invalid" />
    </form>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PositionDialog {
  protected readonly data = inject<PositionDialogData>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<PositionDialog, PositionDialogResult>);
  protected readonly designations = DESIGNATIONS;
  protected readonly parents = this.data.positions.filter(
    (p) => !(this.data.excludedParents ?? []).includes(p.id),
  );

  protected readonly form = inject(FormBuilder).nonNullable.group({
    title: [this.data.position?.title ?? '', [Validators.required, Validators.pattern(/\S/)]],
    // The code names the role permanently: it is only editable when creating.
    code: [
      { value: this.data.position?.code ?? '', disabled: !!this.data.position },
      [Validators.required, Validators.pattern(CODE)],
    ],
    designationCode: new FormControl<string | null>(this.data.position?.designationCode ?? null),
    departmentId: [
      this.data.position?.departmentId ?? this.data.departments[0]?.id ?? '',
      Validators.required,
    ],
    parentId: new FormControl<string | null>(
      this.data.position ? this.data.position.parentId : (this.data.parentId ?? null),
    ),
    roleId: [this.data.position?.roleId ?? this.data.roles[0]?.id ?? '', Validators.required],
  });

  protected save(): void {
    if (this.form.invalid) return;
    const value = this.form.getRawValue();
    this.ref.close({
      code: this.data.position ? null : value.code.trim().toUpperCase(),
      input: {
        title: value.title.trim(),
        designationCode: value.designationCode,
        departmentId: value.departmentId,
        parentId: value.parentId,
        roleId: value.roleId,
      },
    } satisfies PositionDialogResult);
  }
}

// ---------------------------------------------------------------- staff

export interface UserDialogData {
  title: string;
  /** Positions that may be chosen (when adding: only those the server says the caller may create). */
  positions: Position[];
  /** Active people for the manager dropdown (the current manager stays listed). */
  managers: AssignableStaff[];
  /**
   * Employees, CA and CMA articles a NEW login may be linked to; null without hr.view (then the
   * login is created without a person).
   */
  people: LinkablePeople | null;
  user?: StaffMember;
  /** The signed-in user may change position and manager (Board/GM with the move permission). */
  canMove: boolean;
}

export interface UserDialogResult {
  input: Omit<NewStaffInput, 'password' | 'generateTemporaryPassword'>;
  /** Editing only: the new username when it was changed (its own audited endpoint). */
  username?: string;
  /** Only when creating: the admin-chosen password. */
  password?: string;
  generateTemporaryPassword?: boolean;
}

@Component({
  selector: 'app-user-dialog',
  imports: [
    DialogActions,
    ReactiveFormsModule,
    MatButtonModule,
    MatDatepickerModule,
    DateMask,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
  ],
  providers: [provideDayFirstDatepicker()],
  template: `
    <h2 mat-dialog-title>
      {{ data.title }}
      @if (data.user) {
        <span class="code">{{ data.user.username }}</span>
      }
    </h2>
    <form [formGroup]="form" (ngSubmit)="save()">
      <mat-dialog-content class="fields two-columns">
        @if (data.user) {
          <mat-form-field appearance="outline" class="span-2">
            <mat-label>People</mat-label>
            <input matInput [value]="data.user.employeeCode ?? 'Not linked'" disabled />
          </mat-form-field>
        } @else if (data.people) {
          <mat-form-field appearance="outline">
            <mat-label>People</mat-label>
            <mat-select formControlName="peopleKind">
              @for (k of peopleKinds; track k.key) {
                <mat-option [value]="k.key">{{ k.label }}</mat-option>
              }
            </mat-select>
            @if (form.controls.peopleKind.invalid) {
              <mat-error>Required</mat-error>
            }
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>User</mat-label>
            <mat-select formControlName="personId" (selectionChange)="fillName($event.value)">
              @for (p of persons(); track p.id) {
                <mat-option [value]="p.id">{{ p.name }} ({{ p.code }})</mat-option>
              }
            </mat-select>
            @if (form.controls.personId.invalid) {
              <mat-error>Required</mat-error>
            } @else if (!persons().length) {
              <mat-hint>Nobody active in this list yet</mat-hint>
            }
          </mat-form-field>
        }
        <mat-form-field appearance="outline">
          <mat-label>Full name</mat-label>
          <input matInput formControlName="name" cdkFocusInitial />
          @if (form.controls.name.invalid) {
            <mat-error>Required</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Username</mat-label>
          <input
            matInput
            formControlName="username"
            autocomplete="off"
            autocapitalize="none"
            spellcheck="false"
          />
          @if (form.controls.username.invalid) {
            <mat-error>{{
              form.controls.username.hasError('required')
                ? 'Required'
                : '3 to 64 letters, digits, ".", "_", "-" or "@"'
            }}</mat-error>
          } @else {
            <mat-hint>Used to sign in, with the Firm ID</mat-hint>
          }
        </mat-form-field>
        @if (!data.user) {
          <mat-form-field appearance="outline">
            <mat-label>Password</mat-label>
            <input
              matInput
              type="password"
              formControlName="password"
              autocomplete="new-password"
            />
            @if (form.controls.password.invalid) {
              <mat-error>Use at least {{ passwordPolicy().minLength }} characters</mat-error>
            } @else {
              <mat-hint>{{ passwordPolicy().hint }}</mat-hint>
            }
          </mat-form-field>
        }
        <mat-form-field appearance="outline">
          <mat-label>Email (optional)</mat-label>
          <input matInput type="email" formControlName="email" />
          @if (form.controls.email.invalid) {
            <mat-error>Enter a valid email address</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Phone</mat-label>
          <input matInput type="tel" formControlName="phone" />
          @if (form.controls.phone.invalid) {
            <mat-error>Enter a valid phone number</mat-error>
          }
        </mat-form-field>
        @if (data.user) {
          <mat-form-field appearance="outline">
            <mat-label>Date of birth</mat-label>
            <input matInput [matDatepicker]="dob" [max]="today" formControlName="dateOfBirth" />
            <mat-datepicker-toggle matIconSuffix [for]="dob" />
            <mat-datepicker #dob startView="multi-year" />
            @if (form.controls.dateOfBirth.invalid) {
              <mat-error>Enter a valid past date</mat-error>
            }
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Date of joining</mat-label>
            <input matInput [matDatepicker]="doj" formControlName="dateOfJoining" />
            <mat-datepicker-toggle matIconSuffix [for]="doj" />
            <mat-datepicker #doj />
            @if (form.controls.dateOfJoining.invalid) {
              <mat-error>Enter a valid date, not before the date of birth</mat-error>
            }
          </mat-form-field>
        }
        <mat-form-field appearance="outline">
          <mat-label>Position</mat-label>
          <mat-select formControlName="positionId">
            @for (p of data.positions; track p.id) {
              <mat-option [value]="p.id">{{ label(p) }}</mat-option>
            }
          </mat-select>
          @if (form.controls.positionId.disabled) {
            <mat-hint>Only the Board can change a person's position</mat-hint>
          }
        </mat-form-field>
        @if (data.user && data.canMove) {
          <mat-form-field appearance="outline">
            <mat-label>Reporting manager</mat-label>
            <mat-select formControlName="managerId">
              <mat-option [value]="null">Nobody</mat-option>
              @for (u of managers; track u.id) {
                <mat-option [value]="u.id">{{ u.name }} ({{ u.username }})</mat-option>
              }
            </mat-select>
          </mat-form-field>
        }
        @if (data.user) {
          <mat-form-field appearance="outline" class="span-2">
            <mat-label>Address</mat-label>
            <textarea matInput rows="2" formControlName="address"></textarea>
          </mat-form-field>
        }
      </mat-dialog-content>
      <app-dialog-actions [disabled]="form.invalid" />
    </form>
  `,
  styles: `
    .code {
      margin-left: 0.5rem;
      padding: 0.1rem 0.6rem;
      border-radius: 999px;
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
      font: var(--mat-sys-label-large);
      white-space: nowrap;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UserDialog {
  protected readonly data = inject<UserDialogData>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<UserDialog, UserDialogResult>);
  protected readonly today = new Date();
  protected readonly label = positionLabel;
  protected readonly peopleKinds = LINKABLE_PEOPLE_KINDS;
  private readonly policies = inject(PasswordPolicyService);
  protected readonly passwordPolicy = this.policies.policy;
  protected readonly managers = this.data.managers.filter((u) => u.id !== this.data.user?.id);
  /** Creating with hr.view: the login must be linked to a person. */
  private readonly linking = !this.data.user && !!this.data.people;

  protected readonly form = inject(FormBuilder).nonNullable.group({
    peopleKind: new FormControl<LinkablePeopleKind | null>(
      null,
      this.linking ? Validators.required : [],
    ),
    personId: new FormControl<string | null>(null, this.linking ? Validators.required : []),
    name: [this.data.user?.name ?? '', [Validators.required, Validators.pattern(/\S/)]],
    username: [
      this.data.user?.username ?? '',
      [Validators.required, Validators.pattern(USERNAME)],
    ],
    email: [this.data.user?.email ?? '', Validators.email],
    phone: [this.data.user?.phone ?? '', Validators.pattern(PHONE)],
    address: [this.data.user?.address ?? ''],
    dateOfBirth: new FormControl<Date | null>(isoToDate(this.data.user?.dateOfBirth)),
    dateOfJoining: new FormControl<Date | null>(isoToDate(this.data.user?.dateOfJoining)),
    positionId: [
      this.data.user?.positionId ?? this.data.positions[0]?.id ?? '',
      Validators.required,
    ],
    managerId: new FormControl<string | null>(this.data.user?.managerId ?? null),
    password: [''],
  });

  /** The people of the chosen kind (Employee, CA or CMA). */
  private readonly peopleKind = toSignal(this.form.controls.peopleKind.valueChanges, {
    initialValue: null,
  });
  protected readonly persons = computed(() => {
    const kind = this.peopleKind();
    return kind && this.data.people ? this.data.people[kind] : [];
  });

  /** Picking a person fills the full name (still editable). */
  protected fillName(personId: string): void {
    const person = this.persons().find((p) => p.id === personId);
    if (person) this.form.controls.name.setValue(person.name);
  }

  constructor() {
    // A new kind means a new list: the chosen person no longer applies.
    this.form.controls.peopleKind.valueChanges.subscribe(() =>
      this.form.controls.personId.setValue(null),
    );
    // Position and manager only change through the Board; the server enforces it too.
    if (this.data.user && !this.data.canMove) this.form.controls.positionId.disable();
    // Date of birth must be in the past; joining cannot be before birth.
    this.form.controls.dateOfBirth.addValidators((c) =>
      c.value && c.value > this.today ? { future: true } : null,
    );
    this.form.controls.dateOfJoining.addValidators((c) => {
      const born = this.form.controls.dateOfBirth.value;
      return c.value && born && c.value < born ? { beforeBirth: true } : null;
    });
    this.form.controls.dateOfBirth.valueChanges.subscribe(() =>
      this.form.controls.dateOfJoining.updateValueAndValidity(),
    );
    // Creating: the admin types the password (the server checks the full policy).
    this.form.controls.password.addValidators((c) =>
      !this.data.user && String(c.value).length < this.policies.policy().minLength
        ? { short: true }
        : null,
    );
  }

  protected save(): void {
    this.form.controls.password.updateValueAndValidity();
    if (this.form.invalid) return;
    const value = this.form.getRawValue();
    const username = value.username.trim().toLowerCase();
    const changedUsername =
      this.data.user && username !== this.data.user.username ? { username } : {};
    const link =
      value.peopleKind === 'employee'
        ? { employeeId: value.personId }
        : value.peopleKind
          ? { articleId: value.personId }
          : {};
    this.ref.close({
      ...changedUsername,
      input: {
        name: value.name.trim(),
        email: value.email.trim() || null,
        phone: value.phone.trim() || null,
        positionId: value.positionId,
        // Adding: dates, address and manager come from the People record (server side).
        ...(this.data.user
          ? {
              address: value.address.trim() || null,
              dateOfBirth: dateToIso(value.dateOfBirth) || null,
              dateOfJoining: dateToIso(value.dateOfJoining) || null,
              managerId: value.managerId,
            }
          : { username, ...link }),
      },
      ...(this.data.user ? {} : { password: value.password }),
    } satisfies UserDialogResult);
  }
}

// ---------------------------------------------------------------- temporary password

export interface TemporaryPasswordDialogData {
  name: string;
  /** The sign-in name the password belongs to. */
  username: string;
  password: string;
  /** 'reset' when an admin issued a new one for an existing person (default: just created). */
  reason?: 'created' | 'reset';
}

/** Shows a generated temporary password ONCE. It is not stored anywhere and cannot be shown again. */
@Component({
  selector: 'app-temporary-password-dialog',
  imports: [MatButtonModule, MatDialogModule, MatIconModule],
  template: `
    <h2 mat-dialog-title>Temporary password</h2>
    <mat-dialog-content>
      <p>
        {{ data.name }}
        {{ data.reason === 'reset' ? 'has a new password.' : 'was created.' }} Give them this
        temporary password for username <strong>{{ data.username }}</strong
        >. They must choose their own at next sign-in.
      </p>
      <p class="secret" aria-live="polite">
        <code>{{ data.password }}</code>
        <button mat-button type="button" (click)="copy()">
          <mat-icon>content_copy</mat-icon> {{ copied() ? 'Copied' : 'Copy' }}
        </button>
      </p>
      <p class="warn">
        This is the only time it is shown. It is not stored and cannot be retrieved later.
      </p>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-flat-button type="button" mat-dialog-close cdkFocusInitial>
        I have noted it
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .secret {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem;
      padding: 0.75rem 1rem;
      border-radius: 12px;
      background: var(--mat-sys-surface-container);
    }
    code {
      font-size: 1.1rem;
      letter-spacing: 0.04em;
      user-select: all;
    }
    .warn {
      color: var(--mat-sys-error);
      font: var(--mat-sys-body-small);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TemporaryPasswordDialog {
  protected readonly data = inject<TemporaryPasswordDialogData>(MAT_DIALOG_DATA);
  protected readonly copied = signal(false);

  protected copy(): void {
    void navigator.clipboard?.writeText(this.data.password).then(() => this.copied.set(true));
  }
}
