import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { DialogActions } from '../../../shared/components/dialog-actions/dialog-actions';
import { Agent, AgentInput } from '../domain/agent.models';
import { AgentRepository } from '../domain/agent.repository';

/**
 * Creates or edits (when given an agent) an agent: name, address and contact details. The code
 * is issued by the server and never changes, so it is never an input.
 */
@Component({
  selector: 'app-agent-dialog',
  imports: [
    DialogActions,
    ReactiveFormsModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
  ],
  template: `
    <h2 mat-dialog-title>{{ existing ? 'Edit agent' : 'New agent' }}</h2>
    <form [formGroup]="form" (ngSubmit)="save()">
      <mat-dialog-content class="fields">
        <mat-form-field appearance="outline">
          <mat-label>Code</mat-label>
          <input matInput [value]="existing?.code ?? nextCode() ?? '...'" disabled />
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Name</mat-label>
          <input matInput formControlName="name" maxlength="150" cdkFocusInitial />
          @if (form.controls.name.invalid) {
            <mat-error>Required</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Address</mat-label>
          <textarea matInput formControlName="address" rows="3" maxlength="500"></textarea>
          @if (form.controls.address.invalid) {
            <mat-error>Required</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Phone</mat-label>
          <input matInput type="tel" formControlName="phone" maxlength="30" />
          @if (form.controls.phone.invalid) {
            <mat-error>Enter a valid phone number</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Email (optional)</mat-label>
          <input matInput type="email" formControlName="email" maxlength="200" />
          @if (form.controls.email.invalid) {
            <mat-error>Enter a valid email</mat-error>
          }
        </mat-form-field>
      </mat-dialog-content>
      <app-dialog-actions [disabled]="form.invalid" />
    </form>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AgentDialog {
  private readonly ref = inject(MatDialogRef<AgentDialog, AgentInput>);
  protected readonly existing = inject<Agent | null>(MAT_DIALOG_DATA, { optional: true });
  protected readonly nextCode = signal<string | null>(null);
  protected readonly form = inject(FormBuilder).nonNullable.group({
    name: [this.existing?.name ?? '', [Validators.required, Validators.pattern(/\S/)]],
    address: [this.existing?.address ?? '', [Validators.required, Validators.pattern(/\S/)]],
    phone: [
      this.existing?.phone ?? '',
      [Validators.required, Validators.pattern(/^[0-9+()\-\s.,/]{5,30}$/)],
    ],
    email: [this.existing?.email ?? '', [Validators.email]],
  });

  constructor() {
    // Preview only: the server issues the real code when the agent is saved.
    if (!this.existing) {
      inject(AgentRepository)
        .nextCode()
        .subscribe({ next: (code) => this.nextCode.set(code), error: () => undefined });
    }
  }

  protected save(): void {
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    this.ref.close({
      name: v.name.trim(),
      address: v.address.trim(),
      phone: v.phone.trim(),
      email: v.email.trim(),
    } satisfies AgentInput);
  }
}
