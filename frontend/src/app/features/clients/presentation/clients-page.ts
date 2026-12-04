import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { Router, RouterLink } from '@angular/router';
import { ColDef } from 'ag-grid-community';
import { SessionService } from '../../../core/auth/session.service';
import { toApiError } from '../../../core/http/api-error';
import { iconActionsColumn, textColumn } from '../../../shared/ag-grid';
import { DataPage, SummaryItem } from '../../../shared/components/data-page/data-page';
import { FilterSelect } from '../../../shared/components/filter-select/filter-select';
import { Client } from '../domain/client.models';
import { ClientRepository } from '../domain/client.repository';
import { clientTypeSvg } from './client-type-icon';

interface Row {
  id: string;
  clientCode: string;
  name: string;
  type: string;
  kind: 'individual' | 'corporate';
}

/**
 * The client master list. Search (name, code, PAN, GSTIN), the status filter and the paging all
 * happen on the server.
 */
@Component({
  selector: 'app-clients-page',
  imports: [DataPage, FilterSelect, MatButtonModule, MatIconModule, RouterLink],
  template: `
    <app-data-page
      searchPlaceholder="Code, name, PAN"
      [summary]="summary()"
      [columns]="columns"
      [rows]="rows()"
      [serverSide]="true"
      [total]="total()"
      [page]="page()"
      [pageSize]="pageSize()"
      [loading]="loading()"
      [errorMessage]="error()"
      (queryChange)="onQuery($event)"
      (rowClick)="open($event)"
    >
      <ng-container actions>
        @if (canCreate) {
          <a mat-flat-button class="new-client" routerLink="/masters/clients/new">
            <mat-icon>add</mat-icon>
            New client
          </a>
        }
      </ng-container>
      <ng-container filters>
        <app-filter-select
          label="Status"
          allLabel="All"
          [square]="true"
          [options]="statusOptions"
          [(value)]="status"
          (valueChange)="onFilter()"
        />
        <app-filter-select
          label="Type"
          allLabel="All"
          [square]="true"
          [options]="typeOptions"
          [(value)]="type"
          (valueChange)="onFilter()"
        />
      </ng-container>
    </app-data-page>
  `,
  styles: `
    .new-client {
      --mat-button-filled-container-shape: 0;
      --mat-button-filled-horizontal-padding: 12px;
      --mat-button-filled-container-color: var(--brand-deep);
      --mat-button-filled-label-text-color: #ffffff;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientsPage {
  private readonly router = inject(Router);
  private readonly repo = inject(ClientRepository);
  private readonly session = inject(SessionService);
  protected readonly canCreate = this.session.can('clients.create');
  protected readonly canEdit = this.session.can('clients.edit');

  protected readonly status = signal('');
  protected readonly statusOptions = [
    { value: 'Active', label: 'Active' },
    { value: 'Inactive', label: 'Inactive' },
  ];

  protected readonly type = signal('');
  protected readonly typeOptions = [
    { value: 'corporate', label: 'Corporate' },
    { value: 'individual', label: 'Individual' },
  ];

  private readonly items = signal<Client[]>([]);
  protected readonly total = signal(0);
  protected readonly page = signal(1);
  protected readonly pageSize = signal(25);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  private search = '';

  constructor() {
    this.load();
  }

  protected readonly rows = computed<Row[]>(() =>
    this.items().map((c) => ({
      id: c.id,
      clientCode: c.clientCode,
      name: c.name,
      kind: c.clientType,
      type: c.clientType === 'individual' ? 'Individual' : 'Corporate',
    })),
  );

  protected readonly summary = computed<SummaryItem[]>(() => [
    { label: 'Clients', value: String(this.total()), icon: 'business_center' },
  ]);

  protected onQuery(query: { search: string; page: number; pageSize: number }): void {
    this.search = query.search;
    this.page.set(query.page);
    this.pageSize.set(query.pageSize);
    this.load();
  }

  protected onFilter(): void {
    this.page.set(1);
    this.load();
  }

  private load(): void {
    this.loading.set(true);
    this.error.set(null);
    const active = this.status() === '' ? null : this.status() === 'Active';
    this.repo
      .list({
        q: this.search,
        page: this.page(),
        pageSize: this.pageSize(),
        active,
        clientType: this.type() === '' ? null : (this.type() as Client['clientType']),
      })
      .subscribe({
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

  protected open(row: unknown): void {
    void this.router.navigate(['/masters/clients', (row as Row).id]);
  }

  protected readonly columns: ColDef<Row>[] = [
    { ...textColumn<Row>('clientCode', 'Code'), minWidth: 110, flex: 0.8, sortable: false },
    {
      ...textColumn<Row>('name', 'Client', 2),
      minWidth: 220,
      sortable: false,
      cellStyle: { fontSize: '12px' },
    },
    {
      ...textColumn<Row>('type', 'Type'),
      minWidth: 150,
      sortable: false,
      cellRenderer: (p: { data?: Row; value: string }) => {
        const cell = document.createElement('span');
        cell.className = `type-cell type-cell--${p.data?.kind ?? 'corporate'}`;
        const glyph = document.createElement('span');
        glyph.style.display = 'inline-flex';
        glyph.innerHTML = clientTypeSvg(p.data?.kind ?? 'corporate');
        cell.append(glyph, p.value);
        return cell;
      },
    },
    ...(this.canEdit
      ? [
          iconActionsColumn<Row>([
            {
              icon: 'edit',
              emoji: '✏️',
              title: 'Edit',
              run: (row) => void this.router.navigate(['/masters/clients', row.id, 'edit']),
            },
          ]),
        ]
      : []),
  ];
}
