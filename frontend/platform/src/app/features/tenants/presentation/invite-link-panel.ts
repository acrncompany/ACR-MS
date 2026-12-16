import { Clipboard } from '@angular/cdk/clipboard';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { AppConfigService } from '../../../../../../src/app/core/config/app-config.service';
import { formatDateTime } from '../../../../../../src/app/shared/utils/date';
import { InviteLink } from '../domain/tenant.models';

/**
 * The owner's one-time invite link. The server returns it ONCE and stores only its hash, so this
 * is the only time anyone sees it: copy it and send it to the owner.
 */
@Component({
  selector: 'app-invite-link-panel',
  imports: [MatButtonModule, MatFormFieldModule, MatIconModule, MatInputModule],
  template: `
    <p class="hint">
      Shown only now: it is not stored and cannot be shown again (a new link can be issued, which
      revokes this one). Send it to {{ ownerLabel() }}. It expires on {{ expires() }}.
    </p>
    <mat-form-field appearance="outline" class="invite-field">
      <mat-label>Invite link</mat-label>
      <input matInput readonly [value]="invite().url" (focus)="select($event)" />
      <button
        mat-icon-button
        matIconSuffix
        type="button"
        aria-label="Copy the invite link"
        (click)="copy()"
      >
        <mat-icon>{{ copied() ? 'check' : 'content_copy' }}</mat-icon>
      </button>
    </mat-form-field>
  `,
  styles: `
    .invite-field {
      width: 100%;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InviteLinkPanel {
  readonly invite = input.required<InviteLink>();
  readonly ownerLabel = input('the owner');
  private readonly clipboard = inject(Clipboard);
  private readonly locale = inject(AppConfigService).config.locale.locale;
  protected readonly copied = signal(false);
  protected readonly expires = computed(() => formatDateTime(this.invite().expiresAt, this.locale));

  protected copy(): void {
    this.copied.set(this.clipboard.copy(this.invite().url));
  }

  protected select(event: FocusEvent): void {
    (event.target as HTMLInputElement).select();
  }
}
