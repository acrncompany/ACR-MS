import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { DialogActions } from '../../../shared/components/dialog-actions/dialog-actions';
import {
  CodeFormatEntry,
  CodeFormatInput,
  MAX_DIGITS,
  MAX_PREFIX_LENGTH,
  MIN_DIGITS,
} from '../domain/code-format.models';

/** Edits the prefix and digits of one code format. Only affects codes issued afterwards. */
@Component({
  selector: 'app-code-format-dialog',
  imports: [
    DialogActions,
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
  ],
  template: `
    <h2 mat-dialog-title>Format: {{ entry.entity }}</h2>
    <form [formGroup]="form" (ngSubmit)="save()">
      <mat-dialog-content class="fields">
        <mat-form-field appearance="outline">
          <mat-label>Prefix</mat-label>
          <input
            matInput
            formControlName="prefix"
            [maxlength]="maxPrefix"
            cdkFocusInitial
            (input)="upper()"
          />
          <mat-hint>
            Capital letters, digits, "-" or "_".
            {{ entry.key === 'hrPerson' ? 'Empty = the company prefix.' : '' }}
          </mat-hint>
          @if (form.controls.prefix.invalid) {
            <mat-error>Up to {{ maxPrefix }} capital letters, digits, "-" or "_"</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Digits</mat-label>
          <input
            matInput
            type="number"
            formControlName="digits"
            [min]="minDigits"
            [max]="maxDigits"
          />
          @if (form.controls.digits.invalid) {
            <mat-error>{{ minDigits }} to {{ maxDigits }}</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Preview</mat-label>
          <input matInput [value]="preview()" disabled />
          <mat-hint>Applies to new records only. Existing codes never change.</mat-hint>
        </mat-form-field>
      </mat-dialog-content>
      <app-dialog-actions [disabled]="form.invalid" />
    </form>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CodeFormatDialog {
  private readonly ref = inject(MatDialogRef<CodeFormatDialog, CodeFormatInput>);
  protected readonly entry = inject<CodeFormatEntry>(MAT_DIALOG_DATA);
  protected readonly maxPrefix = MAX_PREFIX_LENGTH;
  protected readonly minDigits = MIN_DIGITS;
  protected readonly maxDigits = MAX_DIGITS;
  // HR people: an empty prefix means the company prefix, so the form starts from the one in force.
  private readonly allowEmpty = this.entry.key === 'hrPerson';

  protected readonly form = inject(FormBuilder).nonNullable.group({
    prefix: [
      this.entry.prefix ?? '',
      [Validators.pattern(/^[A-Z0-9_-]{0,10}$/), ...(this.allowEmpty ? [] : [Validators.required])],
    ],
    digits: [
      this.entry.digits ?? MIN_DIGITS,
      [Validators.required, Validators.min(MIN_DIGITS), Validators.max(MAX_DIGITS)],
    ],
  });

  private readonly value = toSignal(this.form.valueChanges, {
    initialValue: this.form.getRawValue(),
  });

  protected readonly preview = computed(() => {
    const v = this.value();
    const prefix = v.prefix ?? '';
    const digits = Math.min(Math.max(Number(v.digits) || MIN_DIGITS, MIN_DIGITS), MAX_DIGITS);
    return `${prefix || (this.allowEmpty ? '(company prefix)' : '')}${'0'.repeat(digits - 1)}1`;
  });

  protected upper(): void {
    const control = this.form.controls.prefix;
    control.setValue(control.value.toUpperCase(), { emitEvent: true });
  }

  protected save(): void {
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    this.ref.close({ prefix: v.prefix.trim(), digits: Number(v.digits) } satisfies CodeFormatInput);
  }
}
