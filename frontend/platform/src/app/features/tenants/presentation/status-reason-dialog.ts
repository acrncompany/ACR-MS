import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { DialogActions } from '../../../../../../src/app/shared/components/dialog-actions/dialog-actions';
import { TenantStatusAction } from '../domain/tenant.models';

export interface StatusReasonData {
  action: TenantStatusAction;
  tenantName: string;
}

const TEXT: Record<TenantStatusAction, { title: string; message: string; save: string }> = {
  suspend: {
    title: 'Suspend tenant',
    message: 'Nobody of this firm can sign in; every open session ends now. Data is kept.',
    save: 'Suspend',
  },
  cancel: {
    title: 'Cancel tenant',
    message: 'The subscription ends: nobody can sign in and every session ends now. Data is kept.',
    save: 'Cancel tenant',
  },
  reactivate: {
    title: 'Reactivate tenant',
    message: 'The tenant becomes Active and its users can sign in again.',
    save: 'Reactivate',
  },
};

/** Asks the (required, audited) reason for a status change; closes with the reason. */
@Component({
  selector: 'app-status-reason-dialog',
  imports: [DialogActions, MatDialogModule, MatFormFieldModule, MatInputModule, ReactiveFormsModule],
  template: `
    <h2 mat-dialog-title>{{ text.title }}</h2>
    <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
      <mat-dialog-content class="fields">
        <p>{{ data.tenantName }}: {{ text.message }}</p>
        <mat-form-field appearance="outline">
          <mat-label>Reason</mat-label>
          <textarea matInput rows="3" formControlName="reason" cdkFocusInitial></textarea>
          <mat-hint>Recorded in the audit log</mat-hint>
          @if (form.controls.reason.invalid && form.controls.reason.touched) {
            <mat-error>At least 3 characters</mat-error>
          }
        </mat-form-field>
      </mat-dialog-content>
      <app-dialog-actions [saveLabel]="text.save" />
    </form>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StatusReasonDialog {
  protected readonly data = inject<StatusReasonData>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<StatusReasonDialog, string>);
  protected readonly text = TEXT[this.data.action];
  protected readonly form = inject(FormBuilder).nonNullable.group({
    reason: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(500)]],
  });

  protected submit(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    this.ref.close(this.form.controls.reason.value.trim());
  }
}
