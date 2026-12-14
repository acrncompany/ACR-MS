import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';

/**
 * The ONE Cancel / Save button pair of every full-page form, for the `<app-page-header>` slot.
 * `formId` is the id of the page's `<form>`.
 */
@Component({
  selector: 'app-form-actions',
  imports: [MatButtonModule, MatIconModule, RouterLink],
  template: `
    <a class="back-btn" mat-stroked-button [routerLink]="cancelLink()">
      <mat-icon>arrow_back</mat-icon> Cancel
    </a>
    <button mat-flat-button type="submit" [attr.form]="formId()" [disabled]="saving()">
      <mat-icon>save</mat-icon> {{ saveLabel() }}
    </button>
  `,
  styles: `
    :host {
      display: contents;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FormActions {
  readonly cancelLink = input.required<string | unknown[]>();
  readonly formId = input.required<string>();
  readonly saving = input(false);
  readonly saveLabel = input('Save');
}
