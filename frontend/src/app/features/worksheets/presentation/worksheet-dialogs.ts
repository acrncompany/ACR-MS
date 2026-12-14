import { DialogActions } from '../../../shared/components/dialog-actions/dialog-actions';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import { SessionService } from '../../../core/auth/session.service';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { SearchSelect } from '../../../shared/components/search-select/search-select';
import { toApiError } from '../../../core/http/api-error';
import { Client } from '../../clients/domain/client.models';
import { ClientRepository } from '../../clients/domain/client.repository';
import {
  ActionPayload,
  AssigneeSlot,
  ReassignPayload,
  RetargetPayload,
} from '../domain/worksheet.models';
import { Assignee } from '../domain/worksheet.repository';
import { ActionDef } from '../domain/workflow.models';
import { TextField } from '../../../shared/components/form-field/form-field';

const DIALOG_STYLES = `
  .content {
    display: grid;
    gap: 0.9rem;
    width: min(28rem, 82vw);
    padding-top: 0.4rem !important;
  }
  .sub {
    margin: 0;
    color: var(--mat-sys-on-surface-variant);
  }
  .error {
    margin: 0;
    color: var(--mat-sys-error);
  }
`;

// ---------------------------------------------------------------- stage action

export interface ActionDialogData {
  workNo: string;
  title: string;
  action: ActionDef;
  slotLabel: string;
  assignees: Assignee[];
  defaultTarget: string;
}

/** Collects what a stage action needs: assignee, target date and/or a comment. */
@Component({
  selector: 'app-action-dialog',
  imports: [DialogActions, MatButtonModule, MatDialogModule, SearchSelect, TextField],
  template: `
    <h2 mat-dialog-title>{{ data.action.label }}</h2>
    <mat-dialog-content class="content">
      <p class="sub">{{ data.workNo }} · {{ data.title }}</p>
      @if (needsAssignee) {
        @if (data.assignees.length) {
          <app-search-select [label]="data.slotLabel" [options]="options" [(value)]="assigneeId" />
        } @else {
          <p class="error" role="alert">There is nobody below you to assign this to.</p>
        }
      }
      @if (needsTarget) {
        <app-text-field label="Target date" type="date" [(value)]="targetDate" />
      }
      <app-text-field
        [label]="data.action.commentRequired ? 'Comment (required)' : 'Comment (optional)'"
        type="textarea"
        [(value)]="comment"
      />
    </mat-dialog-content>
    <app-dialog-actions
      [saveLabel]="data.action.label"
      [disabled]="!valid()"
      (confirmed)="confirm()"
    />
  `,
  styles: DIALOG_STYLES,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ActionDialog {
  protected readonly data = inject<ActionDialogData>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<ActionDialog, ActionPayload>);

  protected readonly needsAssignee = !!this.data.action.needs?.includes('assignee');
  protected readonly needsTarget = !!this.data.action.needs?.includes('targetDate');
  protected readonly options = this.data.assignees.map((a) => ({ value: a.id, label: a.name }));
  protected readonly assigneeId = signal(this.data.assignees[0]?.id ?? '');
  protected readonly targetDate = signal(this.data.defaultTarget);
  protected readonly comment = signal('');

  protected readonly valid = computed(
    () =>
      (!this.needsAssignee || !!this.assigneeId()) &&
      (!this.needsTarget || !!this.targetDate()) &&
      (!this.data.action.commentRequired || !!this.comment().trim()),
  );

  protected confirm(): void {
    if (!this.valid()) return;
    this.ref.close({
      comment: this.comment().trim(),
      targetDate: this.needsTarget ? this.targetDate() : undefined,
      assigneeId: this.needsAssignee ? this.assigneeId() : undefined,
    });
  }
}

// ------------------------------------------------------------------- reassign

export interface ReassignSlotOption {
  slot: AssigneeSlot;
  label: string;
  current: string;
  currentId: string | null;
  candidates: Assignee[];
}

export interface ReassignDialogData {
  workNo: string;
  slots: ReassignSlotOption[];
}

@Component({
  selector: 'app-reassign-dialog',
  imports: [DialogActions, MatButtonModule, MatDialogModule, SearchSelect, TextField],
  template: `
    <h2 mat-dialog-title>Reassign</h2>
    <mat-dialog-content class="content">
      <p class="sub">{{ data.workNo }} · the old and new person are recorded with your reason.</p>
      <app-search-select label="Who to change" [options]="slotOptions" [(value)]="slot" />
      <p class="sub">Currently: {{ selected().current }}</p>
      <app-search-select
        label="New assignee"
        [options]="candidateOptions()"
        [(value)]="assigneeId"
      />
      <app-text-field label="Reason (required)" type="textarea" [(value)]="reason" />
    </mat-dialog-content>
    <app-dialog-actions saveLabel="Reassign" [disabled]="!valid()" (confirmed)="confirm()" />
  `,
  styles: DIALOG_STYLES,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReassignDialog {
  protected readonly data = inject<ReassignDialogData>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<ReassignDialog, ReassignPayload>);

  protected readonly slotOptions = this.data.slots.map((s) => ({ value: s.slot, label: s.label }));
  protected readonly slot = signal<string>(this.data.slots[0]?.slot ?? '');
  protected readonly selected = computed(
    () => this.data.slots.find((s) => s.slot === this.slot()) ?? this.data.slots[0],
  );
  protected readonly candidateOptions = computed(() =>
    this.selected()
      .candidates.filter((c) => c.id !== this.selected().currentId)
      .map((c) => ({ value: c.id, label: c.name })),
  );
  protected readonly assigneeId = signal('');
  protected readonly reason = signal('');
  protected readonly valid = computed(
    () =>
      this.candidateOptions().some((o) => o.value === this.assigneeId()) && !!this.reason().trim(),
  );

  protected confirm(): void {
    if (!this.valid()) return;
    this.ref.close({
      slot: this.selected().slot,
      assigneeId: this.assigneeId(),
      reason: this.reason().trim(),
    });
  }
}

// ------------------------------------------------------------------ re-target

export interface RetargetDialogData {
  workNo: string;
  current: string;
}

@Component({
  selector: 'app-retarget-dialog',
  imports: [DialogActions, MatButtonModule, MatDialogModule, TextField],
  template: `
    <h2 mat-dialog-title>Re-target</h2>
    <mat-dialog-content class="content">
      <p class="sub">
        {{ data.workNo }} · current target {{ data.current || 'not set' }}. The old and new date are
        recorded with your reason.
      </p>
      <app-text-field label="New target date" type="date" [(value)]="targetDate" />
      <app-text-field label="Reason (required)" type="textarea" [(value)]="reason" />
    </mat-dialog-content>
    <app-dialog-actions saveLabel="Re-target" [disabled]="!valid()" (confirmed)="confirm()" />
  `,
  styles: DIALOG_STYLES,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RetargetDialog {
  protected readonly data = inject<RetargetDialogData>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<RetargetDialog, RetargetPayload>);

  protected readonly targetDate = signal('');
  protected readonly reason = signal('');
  protected readonly valid = computed(() => !!this.targetDate() && !!this.reason().trim());

  protected confirm(): void {
    if (this.valid()) {
      this.ref.close({ targetDate: this.targetDate(), reason: this.reason().trim() });
    }
  }
}

// ------------------------------------------------------------------ new sheet

/** Only the client is chosen here; the works are chosen on the sheet itself. */
@Component({
  selector: 'app-new-sheet-dialog',
  imports: [DialogActions, MatButtonModule, MatDialogModule, MatIconModule, SearchSelect],
  template: `
    <h2 mat-dialog-title>New Work Sheet</h2>
    <mat-dialog-content class="content">
      <app-search-select
        label="Client"
        emptyText="No matching client"
        [explicitSearch]="true"
        [localFilter]="false"
        [loading]="searching()"
        [options]="clientOptions()"
        [error]="searchError()"
        [(value)]="clientId"
        (searchRequest)="search($event)"
      />
      @if (clientId()) {
        <p class="sub">No pending invoices.</p>
      }
      @if (canCreateClient && !clientId()) {
        <div class="center">
          <button mat-flat-button type="button" (click)="createClient()">
            <mat-icon>add</mat-icon>
            New client
          </button>
        </div>
      }
    </mat-dialog-content>
    <app-dialog-actions saveLabel="Create" [disabled]="!clientId()" (confirmed)="confirm()" />
  `,
  styles: [
    DIALOG_STYLES,
    `
      /* Large dialog; the client field stays at the top. */
      .content {
        align-content: start;
        width: min(34rem, 90vw);
        min-height: 18rem;
      }
      .center {
        display: flex;
        justify-content: center;
      }
    `,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NewSheetDialog {
  private readonly clientRepo = inject(ClientRepository);
  private readonly ref = inject(MatDialogRef<NewSheetDialog, string>);
  private readonly router = inject(Router);
  protected readonly canCreateClient = inject(SessionService).can('clients.create');

  private readonly found = signal<Client[]>([]);
  protected readonly clientOptions = computed(() =>
    this.found().map((c) => ({
      value: c.id,
      label: `${c.clientCode} · ${c.name}`,
      shortLabel: c.name,
    })),
  );
  protected readonly clientId = signal('');
  protected readonly searching = signal(false);
  protected readonly searchError = signal<string | null>(null);

  /** Searches active clients by client code and name only. */
  protected search(q: string): void {
    this.searching.set(true);
    this.searchError.set(null);
    this.found.set([]);
    this.clientRepo.list({ q, page: 1, pageSize: 20, active: true }).subscribe({
      next: (page) => {
        // The server also matches PAN and GSTIN; this picker filters by code and name only.
        const needle = q.trim().toLowerCase();
        this.found.set(
          page.items.filter(
            (c) =>
              !needle ||
              c.clientCode.toLowerCase().includes(needle) ||
              c.name.toLowerCase().includes(needle),
          ),
        );
        this.searching.set(false);
      },
      error: (e: unknown) => {
        this.searching.set(false);
        this.searchError.set(toApiError(e).message);
      },
    });
  }

  /** Leaves the dialog for the client creation page (no sheet is started). */
  protected createClient(): void {
    this.ref.close();
    void this.router.navigate(['/masters/clients/new']);
  }

  /** Closes with the chosen client's id; the sheet itself is created later, on its own page. */
  protected confirm(): void {
    if (this.clientId()) this.ref.close(this.clientId());
  }
}
