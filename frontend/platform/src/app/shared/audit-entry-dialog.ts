import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';

export interface AuditEntryView {
  when: string;
  action: string;
  admin: string;
  tenant: string;
  target: string;
  reason: string | null;
  ip: string | null;
  before: unknown;
  after: unknown;
}

/** One platform audit entry in full, with its before/after values. Read-only. */
@Component({
  selector: 'app-audit-entry-dialog',
  imports: [MatButtonModule, MatDialogModule],
  template: `
    <h2 mat-dialog-title>{{ data.action }}</h2>
    <mat-dialog-content>
      <dl class="audit-facts">
        <dt>When</dt>
        <dd>{{ data.when }}</dd>
        <dt>Admin</dt>
        <dd>{{ data.admin }}</dd>
        <dt>Tenant</dt>
        <dd>{{ data.tenant || '—' }}</dd>
        <dt>Target</dt>
        <dd>{{ data.target }}</dd>
        <dt>Reason</dt>
        <dd>{{ data.reason ?? '—' }}</dd>
        <dt>IP address</dt>
        <dd>{{ data.ip ?? '—' }}</dd>
      </dl>
      @if (data.before) {
        <h3>Before</h3>
        <pre>{{ json(data.before) }}</pre>
      }
      @if (data.after) {
        <h3>After</h3>
        <pre>{{ json(data.after) }}</pre>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-flat-button type="button" mat-dialog-close>Close</button>
    </mat-dialog-actions>
  `,
  styles: `
    .audit-facts {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: 0.35rem 1rem;
      margin: 0;
    }
    dt {
      color: var(--mat-sys-on-surface-variant);
    }
    dd {
      margin: 0;
    }
    h3 {
      margin: 1rem 0 0.25rem;
      font: var(--mat-sys-title-small);
    }
    pre {
      margin: 0;
      padding: 0.75rem;
      overflow: auto;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 0;
      background: var(--mat-sys-surface-container-low);
      font-size: 0.8rem;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuditEntryDialog {
  protected readonly data = inject<AuditEntryView>(MAT_DIALOG_DATA);
  protected json(value: unknown): string {
    return JSON.stringify(value, null, 2);
  }
}
