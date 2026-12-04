import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { ImportResult } from '../domain/people-directory.models';

/** Shows what an Excel import saved and which sheet rows were refused (and why). */
@Component({
  selector: 'app-import-result-dialog',
  imports: [MatDialogModule, MatButtonModule],
  template: `
    <h2 mat-dialog-title>Import result</h2>
    <mat-dialog-content>
      <p>
        <strong>{{ data.created }}</strong> of {{ data.total }} rows saved.
        @if (data.errors.length) {
          <strong>{{ data.errors.length }}</strong> not saved — fix them in the sheet and import
          only those rows again.
        }
      </p>
      @if (data.errors.length) {
        <ul class="errors">
          @for (e of data.errors; track e.row) {
            <li>Row {{ e.row }}: {{ e.message }}</li>
          }
        </ul>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-flat-button mat-dialog-close>Close</button>
    </mat-dialog-actions>
  `,
  styles: `
    .errors {
      margin: 0;
      padding-left: 18px;
      color: var(--mat-sys-error);
      font-size: 13px;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ImportResultDialog {
  protected readonly data = inject<ImportResult>(MAT_DIALOG_DATA);
}
