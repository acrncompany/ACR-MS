import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  Injector,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ColDef } from 'ag-grid-community';
import { SessionService } from '../../../core/auth/session.service';
import { toApiError } from '../../../core/http/api-error';
import { iconActionsColumn, textColumn } from '../../../shared/ag-grid';
import { DataPage, SummaryItem } from '../../../shared/components/data-page/data-page';
import { Agent, AgentInput } from '../domain/agent.models';
import { AgentRepository } from '../domain/agent.repository';
import { AgentDialog } from './agent-dialog';

/**
 * The agents master list (same layout as the other masters). Search and paging happen on the
 * server. Agents are created and edited in a dialog; the server issues the code.
 */
@Component({
  selector: 'app-agents-page',
  imports: [DataPage, MatButtonModule, MatIconModule],
  template: `
    <app-data-page
      searchPlaceholder="Code, name, phone, email"
      [summary]="summary()"
      [columns]="columns"
      [rows]="items()"
      [serverSide]="true"
      [showEmptyMessage]="false"
      [total]="total()"
      [page]="page()"
      [pageSize]="pageSize()"
      [loading]="loading()"
      [errorMessage]="error()"
      (queryChange)="onQuery($event)"
    >
      <ng-container actions>
        @if (canCreate) {
          <button mat-flat-button type="button" class="new-item" (click)="add()">
            <mat-icon>add</mat-icon> New
          </button>
        }
      </ng-container>
    </app-data-page>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AgentsPage {
  private readonly repo = inject(AgentRepository);
  private readonly dialog = inject(MatDialog);
  // Dialogs get this injector so they can see the route-scoped repository.
  private readonly injector = inject(Injector);
  private readonly snackBar = inject(MatSnackBar);
  // The backend uses the same permission for create and edit.
  protected readonly canCreate = inject(SessionService).can('clients.create');

  protected readonly items = signal<Agent[]>([]);
  protected readonly total = signal(0);
  protected readonly page = signal(1);
  protected readonly pageSize = signal(25);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  private search = '';

  constructor() {
    this.load();
  }

  protected readonly summary = computed<SummaryItem[]>(() => [
    { label: 'Agents', value: String(this.total()), icon: 'handshake' },
  ]);

  protected onQuery(query: { search: string; page: number; pageSize: number }): void {
    this.search = query.search;
    this.page.set(query.page);
    this.pageSize.set(query.pageSize);
    this.load();
  }

  protected add(): void {
    this.dialog
      .open(AgentDialog, { injector: this.injector })
      .afterClosed()
      .subscribe((input?: AgentInput) => input && this.create(input));
  }

  private edit(row: Agent): void {
    this.dialog
      .open(AgentDialog, { injector: this.injector, data: row })
      .afterClosed()
      .subscribe((input?: AgentInput) => input && this.update(row, input));
  }

  private create(input: AgentInput): void {
    this.repo.create(input).subscribe({
      next: (created) => {
        this.snackBar.open(`Saved as ${created.code}`, 'OK', { duration: 3000 });
        this.load();
      },
      error: (e: unknown) => this.snackBar.open(toApiError(e).message, 'OK', { duration: 8000 }),
    });
  }

  private update(row: Agent, input: AgentInput): void {
    this.repo.update(row.id, input).subscribe({
      next: (updated) => {
        this.snackBar.open(`${updated.code} updated`, 'OK', { duration: 3000 });
        this.load();
      },
      error: (e: unknown) => this.snackBar.open(toApiError(e).message, 'OK', { duration: 8000 }),
    });
  }

  private load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.repo.list({ q: this.search, page: this.page(), pageSize: this.pageSize() }).subscribe({
      next: (result) => {
        this.items.set(result.items);
        this.total.set(result.total);
        this.loading.set(false);
      },
      error: (e: unknown) => {
        this.items.set([]);
        this.total.set(0);
        this.loading.set(false);
        this.error.set(toApiError(e).message);
      },
    });
  }

  protected readonly columns: ColDef<Agent>[] = [
    { ...textColumn<Agent>('code', 'Code'), minWidth: 110, flex: 1, sortable: false },
    { ...textColumn<Agent>('name', 'Name', 2), minWidth: 180, sortable: false },
    { ...textColumn<Agent>('phone', 'Phone'), minWidth: 130, flex: 1, sortable: false },
    { ...textColumn<Agent>('email', 'Email', 2), minWidth: 180, sortable: false },
    { ...textColumn<Agent>('address', 'Address', 3), minWidth: 220, sortable: false },
    ...(this.canCreate
      ? [
          iconActionsColumn<Agent>([
            { icon: 'edit', emoji: '✏️', title: 'Edit', run: (row) => this.edit(row) },
          ]),
        ]
      : []),
  ];
}
