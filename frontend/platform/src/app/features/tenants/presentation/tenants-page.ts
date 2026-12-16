import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { Router, RouterLink } from '@angular/router';
import { ColDef } from 'ag-grid-community';
import { AppConfigService } from '../../../../../../src/app/core/config/app-config.service';
import { toApiError } from '../../../../../../src/app/core/http/api-error';
import {
  numberColumn,
  statusColumn,
  textColumn,
} from '../../../../../../src/app/shared/ag-grid';
import {
  DataPage,
  SummaryItem,
} from '../../../../../../src/app/shared/components/data-page/data-page';
import { FilterSelect } from '../../../../../../src/app/shared/components/filter-select/filter-select';
import { formatDate } from '../../../../../../src/app/shared/utils/date';
import { STATUS_LABEL, TenantListRow, TenantStatus } from '../domain/tenant.models';
import { TenantsRepository } from '../domain/tenants.repository';

interface Row {
  id: string;
  firmCode: string;
  name: string;
  status: string;
  plan: string;
  users: number;
  created: string;
}

/** Every tenant (cross-tenant list through the platform API). Search, filter and paging on the server. */
@Component({
  selector: 'app-tenants-page',
  imports: [DataPage, FilterSelect, MatButtonModule, MatIconModule, RouterLink],
  template: `
    <app-data-page
      title="Tenants"
      searchPlaceholder="Firm ID, name"
      [summary]="summary()"
      [columns]="columns"
      [rows]="rows()"
      [serverSide]="true"
      [total]="total()"
      [page]="page()"
      [pageSize]="pageSize()"
      [loading]="loading()"
      [errorMessage]="error()"
      [clickableRows]="true"
      (queryChange)="onQuery($event)"
      (rowClick)="open($event)"
    >
      <ng-container actions>
        <a mat-flat-button routerLink="/tenants/new"><mat-icon>add</mat-icon> New tenant</a>
      </ng-container>
      <ng-container filters>
        <app-filter-select
          label="Status"
          allLabel="All"
          [options]="statusOptions"
          [(value)]="status"
          (valueChange)="onFilter()"
        />
      </ng-container>
    </app-data-page>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TenantsPage {
  private readonly repo = inject(TenantsRepository);
  private readonly router = inject(Router);
  private readonly locale = inject(AppConfigService).config.locale.locale;

  protected readonly status = signal('');
  protected readonly statusOptions = (Object.keys(STATUS_LABEL) as TenantStatus[]).map((s) => ({
    value: s,
    label: STATUS_LABEL[s],
  }));
  private readonly items = signal<TenantListRow[]>([]);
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
    this.items().map((t) => ({
      id: t.id,
      firmCode: t.firmCode,
      name: t.name,
      status: STATUS_LABEL[t.status],
      plan: t.planName ?? '',
      users: t.userCount,
      created: formatDate(t.createdAt, this.locale),
    })),
  );

  protected readonly summary = computed<SummaryItem[]>(() => [
    { label: 'Tenants', value: String(this.total()), icon: 'apartment' },
  ]);

  protected readonly columns: ColDef<Row>[] = [
    { ...textColumn<Row>('firmCode', 'Firm ID'), minWidth: 110, flex: 0.7, sortable: false },
    { ...textColumn<Row>('name', 'Name', 2), minWidth: 200, sortable: false },
    { ...statusColumn<Row>('status'), sortable: false },
    { ...textColumn<Row>('plan', 'Plan'), sortable: false },
    { ...numberColumn<Row>('users', 'Users'), sortable: false },
    { ...textColumn<Row>('created', 'Created'), sortable: false },
  ];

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

  protected open(row: unknown): void {
    void this.router.navigate(['/tenants', (row as Row).id]);
  }

  private load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.repo
      .list({
        search: this.search,
        status: (this.status() || null) as TenantStatus | null,
        page: this.page(),
        pageSize: this.pageSize(),
      })
      .subscribe({
        next: (result) => {
          this.items.set(result.rows);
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
}
