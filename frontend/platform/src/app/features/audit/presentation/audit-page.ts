import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { ColDef } from 'ag-grid-community';
import { AppConfigService } from '../../../../../../src/app/core/config/app-config.service';
import { toApiError } from '../../../../../../src/app/core/http/api-error';
import { textColumn } from '../../../../../../src/app/shared/ag-grid';
import {
  DataPage,
  SummaryItem,
} from '../../../../../../src/app/shared/components/data-page/data-page';
import {
  FilterOption,
  FilterSelect,
} from '../../../../../../src/app/shared/components/filter-select/filter-select';
import { formatDateTime } from '../../../../../../src/app/shared/utils/date';
import { AuditEntryDialog, AuditEntryView } from '../../../shared/audit-entry-dialog';
import { TenantsRepository } from '../../tenants/domain/tenants.repository';
import { PlatformAuditEntry } from '../domain/audit.models';
import { AuditRepository } from '../domain/audit.repository';

/**
 * Every platform action (sign-ins, tenant create/update/status/invite, ...), newest first. Paged
 * on the server and filtered by tenant, platform admin and action.
 */
@Component({
  selector: 'app-audit-page',
  imports: [DataPage, FilterSelect],
  template: `
    <app-data-page
      title="Audit log"
      searchPlaceholder="Filter this page"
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
      <ng-container filters>
        <app-filter-select
          label="Tenant"
          allLabel="All"
          [options]="tenantOptions()"
          [(value)]="tenantId"
          (valueChange)="onFilter()"
        />
        <app-filter-select
          label="Admin"
          allLabel="All"
          [options]="adminOptions()"
          [(value)]="actorId"
          (valueChange)="onFilter()"
        />
        <app-filter-select
          label="Action"
          allLabel="All"
          [options]="actionOptions()"
          [(value)]="action"
          (valueChange)="onFilter()"
        />
      </ng-container>
    </app-data-page>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuditPage {
  private readonly repo = inject(AuditRepository);
  private readonly tenants = inject(TenantsRepository);
  private readonly dialog = inject(MatDialog);
  private readonly locale = inject(AppConfigService).config.locale.locale;

  protected readonly tenantId = signal('');
  protected readonly actorId = signal('');
  protected readonly action = signal('');
  protected readonly tenantOptions = signal<FilterOption[]>([]);
  protected readonly adminOptions = signal<FilterOption[]>([]);
  protected readonly actionOptions = signal<FilterOption[]>([]);

  private readonly items = signal<PlatformAuditEntry[]>([]);
  protected readonly total = signal(0);
  protected readonly page = signal(1);
  protected readonly pageSize = signal(25);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);

  constructor() {
    this.repo.filters().subscribe({
      next: (filters) => {
        this.actionOptions.set(filters.actions.map((a) => ({ value: a, label: a })));
        this.adminOptions.set(
          filters.admins.map((u) => ({
            value: u.id,
            label: u.isActive ? u.name : `${u.name} (inactive)`,
          })),
        );
      },
      error: () => undefined,
    });
    // The tenant filter lists the 200 newest tenants (enough for now; a search comes with scale).
    this.tenants.list({ search: '', status: null, page: 1, pageSize: 200 }).subscribe({
      next: (page) =>
        this.tenantOptions.set(
          page.rows.map((t) => ({ value: t.id, label: `${t.firmCode} · ${t.name}` })),
        ),
      error: () => undefined,
    });
    this.load();
  }

  protected readonly rows = computed<AuditEntryView[]>(() =>
    this.items().map((r) => ({
      when: formatDateTime(r.at, this.locale),
      action: r.action,
      admin: r.actor ? `${r.actor.name} (${r.actor.username})` : 'System',
      tenant: r.tenant ? `${r.tenant.firmCode} · ${r.tenant.name}` : '',
      target: r.targetId ? `${r.targetType} ${r.targetId}` : r.targetType,
      reason: r.reason,
      ip: r.ip,
      before: r.before,
      after: r.after,
    })),
  );

  protected readonly summary = computed<SummaryItem[]>(() => [
    { label: 'Entries', value: String(this.total()), icon: 'history' },
  ]);

  protected readonly columns: ColDef<AuditEntryView>[] = [
    { ...textColumn<AuditEntryView>('when', 'When'), minWidth: 150, sortable: false },
    { ...textColumn<AuditEntryView>('action', 'Action', 1.5), minWidth: 200, sortable: false },
    { ...textColumn<AuditEntryView>('tenant', 'Tenant', 1.5), minWidth: 180, sortable: false },
    { ...textColumn<AuditEntryView>('admin', 'Admin', 1.5), minWidth: 180, sortable: false },
    { ...textColumn<AuditEntryView>('reason', 'Reason', 1.2), sortable: false },
  ];

  protected onQuery(query: { page: number; pageSize: number }): void {
    this.page.set(query.page);
    this.pageSize.set(query.pageSize);
    this.load();
  }

  protected onFilter(): void {
    this.page.set(1);
    this.load();
  }

  protected open(row: unknown): void {
    this.dialog.open(AuditEntryDialog, { data: row as AuditEntryView, width: '40rem' });
  }

  private load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.repo
      .list({
        tenantId: this.tenantId() || null,
        actorId: this.actorId() || null,
        action: this.action() || null,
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
