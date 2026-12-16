import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  Injector,
  signal,
} from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ColDef } from 'ag-grid-community';
import { SessionService } from '../../../core/auth/session.service';
import { toApiError } from '../../../core/http/api-error';
import { iconActionsColumn, textColumn } from '../../../shared/ag-grid';
import { DataPage, SummaryItem } from '../../../shared/components/data-page/data-page';
import { CodeFormatEntry, CodeFormatInput } from '../domain/code-format.models';
import { CodeFormatRepository } from '../domain/code-format.repository';
import { CodeFormatDialog } from './code-format-dialog';

/**
 * Settings > Format Config: every permanent code, its format and the next code. Prefix and digits
 * are editable (a change only affects codes issued afterwards).
 */
@Component({
  selector: 'app-code-formats-page',
  imports: [DataPage],
  template: `
    <app-data-page
      title="Format Config"
      searchPlaceholder="Entity, prefix"
      [summary]="summary()"
      [columns]="columns"
      [rows]="rows()"
      [loading]="loading()"
      [errorMessage]="error()"
    />
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CodeFormatsPage {
  private readonly repo = inject(CodeFormatRepository);
  private readonly dialog = inject(MatDialog);
  // Dialogs get this injector so they can see the route-scoped repository.
  private readonly injector = inject(Injector);
  private readonly snackBar = inject(MatSnackBar);
  private readonly canEdit = inject(SessionService).can('settings.edit');

  protected readonly rows = signal<CodeFormatEntry[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);

  protected readonly summary = computed<SummaryItem[]>(() => [
    { label: 'Code formats', value: String(this.rows().length), icon: 'tag' },
    {
      label: 'Customised',
      value: String(this.rows().filter((r) => r.custom).length),
      icon: 'edit',
    },
  ]);

  constructor() {
    this.load();
  }

  private load(): void {
    this.repo.list().subscribe({
      next: (rows) => {
        this.rows.set(rows);
        this.loading.set(false);
      },
      error: (e: unknown) => {
        this.loading.set(false);
        this.error.set(toApiError(e).message);
      },
    });
  }

  private edit(row: CodeFormatEntry): void {
    this.dialog
      .open(CodeFormatDialog, { injector: this.injector, data: row })
      .afterClosed()
      .subscribe((input?: CodeFormatInput) => input && this.save(row, input));
  }

  private save(row: CodeFormatEntry, input: CodeFormatInput): void {
    this.repo.save(row.key, input).subscribe({
      next: () => this.done(`${row.entity}: format saved`),
      error: (e: unknown) => this.snackBar.open(toApiError(e).message, 'OK', { duration: 8000 }),
    });
  }

  private reset(row: CodeFormatEntry): void {
    this.repo.reset(row.key).subscribe({
      next: () => this.done(`${row.entity}: back to the default format`),
      error: (e: unknown) => this.snackBar.open(toApiError(e).message, 'OK', { duration: 8000 }),
    });
  }

  private done(message: string): void {
    this.snackBar.open(message, 'OK', { duration: 3000 });
    this.load();
  }

  protected readonly columns: ColDef<CodeFormatEntry>[] = [
    { ...textColumn<CodeFormatEntry>('entity', 'Entity', 3), minWidth: 220 },
    { ...textColumn<CodeFormatEntry>('usedIn', 'Used in', 2), minWidth: 180 },
    { ...textColumn<CodeFormatEntry>('pattern', 'Format', 2), minWidth: 160 },
    {
      ...textColumn<CodeFormatEntry>('digits', 'Digits'),
      valueFormatter: (p) => (p.value === null ? '—' : String(p.value)),
    },
    {
      ...textColumn<CodeFormatEntry>('nextCode', 'Next code'),
      valueFormatter: (p) => p.value ?? '—',
    },
    {
      ...textColumn<CodeFormatEntry>('custom', 'Source'),
      valueGetter: (p) => (p.data?.custom ? 'Customised' : 'Default'),
    },
    ...(this.canEdit
      ? [
          iconActionsColumn<CodeFormatEntry>([
            {
              icon: 'edit',
              emoji: '✏️',
              title: 'Edit format',
              run: (row) => this.edit(row),
            },
            {
              icon: 'undo',
              title: 'Reset to default',
              visible: (row) => row.custom,
              run: (row) => this.reset(row),
            },
          ]),
        ]
      : []),
  ];
}
