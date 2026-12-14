import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  Injector,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { RowClassParams } from 'ag-grid-community';
import { SessionService } from '../../../core/auth/session.service';
import { DataPage, SummaryItem } from '../../../shared/components/data-page/data-page';
import { FilterSelect } from '../../../shared/components/filter-select/filter-select';
import { WorksheetRepository } from '../domain/worksheet.repository';
import { NewSheetDialog } from './worksheet-dialogs';
import { sheetColumns } from './sheet-grid';
import { SheetRow, WorksheetContext } from './worksheet.context';

/** All work sheets the signed-in user may see, with filters. */
@Component({
  selector: 'app-worksheet-list-page',
  imports: [DataPage, FilterSelect, MatButtonModule, MatIconModule],
  template: `
    <app-data-page
      searchPlaceholder="Work no, client, work"
      [summary]="summary()"
      [summaryLabels]="true"
      [columns]="columns()"
      [rows]="filtered()"
      [clickableRows]="true"
      [getRowClass]="rowClass"
      (rowClick)="open($event)"
    >
      <ng-container actions>
        @if (canCreate) {
          <button mat-flat-button type="button" (click)="create()">
            <mat-icon>add</mat-icon>
            New Work Sheet
          </button>
        }
      </ng-container>
      <ng-container filters>
        <app-filter-select label="Work type" [options]="typeOptions()" [(value)]="type" />
        <app-filter-select label="Overdue" [options]="overdueOptions" [(value)]="onlyOverdue" />
      </ng-container>
    </app-data-page>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WorksheetListPage {
  protected readonly ctx = inject(WorksheetContext);
  private readonly repo = inject(WorksheetRepository);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly injector = inject(Injector);
  private readonly session = inject(SessionService);

  protected readonly canCreate = this.session.can('worksheet.create');

  protected readonly rows = this.ctx.rows;
  protected readonly type = signal('');
  protected readonly onlyOverdue = signal('');
  protected readonly overdueOptions = [{ value: 'yes', label: 'Overdue only' }];

  protected readonly typeOptions = computed(() =>
    this.ctx.workTypes().map((t) => ({ value: t.key, label: t.label })),
  );
  protected readonly filtered = computed<SheetRow[]>(() =>
    this.rows().filter(
      (r) =>
        (!this.type() || r.sheet.workIds.includes(this.type())) &&
        (!this.onlyOverdue() || r.overdue),
    ),
  );

  protected readonly openCount = computed(() => this.rows().filter((r) => !r.closed).length);
  protected readonly overdue = computed(() => this.rows().filter((r) => r.overdue).length);
  protected readonly sentBack = computed(() => this.rows().filter((r) => r.sentBack).length);
  protected readonly closed = computed(() => this.rows().filter((r) => r.closed).length);

  protected readonly columns = computed(() => sheetColumns(this.ctx.locale.locale, this.ctx.today));
  protected readonly summary = computed<SummaryItem[]>(() => [
    { label: 'Open sheets', value: '' + this.openCount(), icon: 'assignment' },
    { label: 'Overdue', value: '' + this.overdue(), icon: 'warning', tone: 'red' },
    { label: 'In rework', value: '' + this.sentBack(), icon: 'replay', tone: 'amber' },
    { label: 'Closed', value: '' + this.closed(), icon: 'lock', tone: 'blue' },
  ]);
  protected readonly rowClass = (p: RowClassParams): string | undefined =>
    (p.data as SheetRow | undefined)?.overdue ? 'row-overdue' : undefined;

  protected open(row: unknown): void {
    this.go((row as SheetRow).id);
  }

  private go(id: string): void {
    void this.router.navigate(['/worksheets', id]);
  }

  protected create(): void {
    this.dialog
      .open(NewSheetDialog, { injector: this.injector })
      .afterClosed()
      .subscribe((clientId?: string) => {
        if (clientId) void this.router.navigate(['/worksheets/new'], { queryParams: { clientId } });
      });
  }
}
