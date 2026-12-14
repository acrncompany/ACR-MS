import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule } from '@angular/material/dialog';

/**
 * The ONE Cancel / Save footer of every form dialog. Put it inside the dialog's `<form>`; the
 * submit button triggers `(ngSubmit)`. Never write `<mat-dialog-actions>` by hand for a form.
 */
@Component({
  selector: 'app-dialog-actions',
  imports: [MatButtonModule, MatDialogModule],
  template: `
    <mat-dialog-actions align="end">
      <button mat-button type="button" mat-dialog-close>Cancel</button>
      <button mat-flat-button type="submit" [disabled]="disabled()" (click)="confirmed.emit()">
        {{ saveLabel() }}
      </button>
    </mat-dialog-actions>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DialogActions {
  readonly saveLabel = input('Save');
  readonly disabled = input(false);
  /** For dialogs without a `<form>`: emits when the main button is clicked. */
  readonly confirmed = output<void>();
}
