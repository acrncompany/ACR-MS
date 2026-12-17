import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute } from '@angular/router';
import { ColDef } from 'ag-grid-community';
import { AppConfigService } from '../../../../../../src/app/core/config/app-config.service';
import { toApiError } from '../../../../../../src/app/core/http/api-error';
import { textColumn } from '../../../../../../src/app/shared/ag-grid';
import { DataPage } from '../../../../../../src/app/shared/components/data-page/data-page';
import { formatDateTime } from '../../../../../../src/app/shared/utils/date';
import { AuditEntryDialog, AuditEntryView } from '../../../shared/audit-entry-dialog';
import { PlatformAuditRow } from '../domain/tenant.models';
import { TenantsRepository } from '../domain/tenants.repository';
import { TenantDetailStore } from './tenant-detail.store';

/** Platform actions on this tenant, newest first (paged on the server). */
@Component({
  selector: 'app-tenant-audit-page',
  imports: [DataPage],
  template: `
    <app-data-page
      searchPlaceholder="Filter this page"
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
    />
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TenantAuditPage {
  private readonly repo = inject(TenantsRepository);
  private readonly store = inject(TenantDetailStore);
  private readonly dialog = inject(MatDialog);
  /** The tenant id comes from the detail route (the parent of this tab). */
  private readonly tenantId = inject(ActivatedRoute).parent?.snapshot.paramMap.get('id') ?? '';
  private readonly locale = inject(AppConfigService).config.locale.locale;
  private readonly items = signal<PlatformAuditRow[]>([]);
  protected readonly total = signal(0);
  protected readonly page = signal(1);
  protected readonly pageSize = signal(25);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);

  protected readonly rows = computed<AuditEntryView[]>(() => {
    const tenant = this.store.detail();
    return this.items().map((r) => ({
      when: formatDateTime(r.at, this.locale),
      action: r.action,
      admin: r.actor ? `${r.actor.name} (${r.actor.username})` : 'System',
      tenant: tenant ? `${tenant.firmCode} · ${tenant.name}` : '',
      target: r.targetId ? `${r.targetType} ${r.targetId}` : r.targetType,
      reason: r.reason,
      ip: r.ip,
      before: r.before,
      after: r.after,
    }));
  });

  protected readonly columns: ColDef<AuditEntryView>[] = [
    { ...textColumn<AuditEntryView>('when', 'When'), minWidth: 150, sortable: false },
    { ...textColumn<AuditEntryView>('action', 'Action', 1.5), minWidth: 200, sortable: false },
    { ...textColumn<AuditEntryView>('admin', 'Admin', 1.5), minWidth: 180, sortable: false },
    { ...textColumn<AuditEntryView>('reason', 'Reason', 1.5), sortable: false },
  ];

  constructor() {
    this.load();
  }

  protected onQuery(query: { page: number; pageSize: number }): void {
    this.page.set(query.page);
    this.pageSize.set(query.pageSize);
    this.load();
  }

  protected open(row: unknown): void {
    this.dialog.open(AuditEntryDialog, { data: row as AuditEntryView, width: '40rem' });
  }

  private load(): void {
    const id = this.tenantId;
    if (!id) return;
    this.loading.set(true);
    this.error.set(null);
    this.repo.audit(id, this.page(), this.pageSize()).subscribe({
      next: (result) => {
        this.items.set(result.rows);
        this.total.set(result.total);
        this.loading.set(false);
      },
      error: (e: unknown) => {
        this.loading.set(false);
        this.error.set(toApiError(e).message);
      },
    });
  }
}
