import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { InviteLink } from '../domain/tenant.models';
import { InviteLinkPanel } from './invite-link-panel';

/** Shows a freshly issued invite link once (after a resend). */
@Component({
  selector: 'app-invite-link-dialog',
  imports: [InviteLinkPanel, MatButtonModule, MatDialogModule],
  template: `
    <h2 mat-dialog-title>New invite link</h2>
    <mat-dialog-content class="fields">
      <app-invite-link-panel [invite]="data.invite" [ownerLabel]="data.ownerLabel" />
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-flat-button type="button" mat-dialog-close>Done</button>
    </mat-dialog-actions>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InviteLinkDialog {
  protected readonly data = inject<{ invite: InviteLink; ownerLabel: string }>(MAT_DIALOG_DATA);
}
