import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { AppConfigService } from '../../../../../../src/app/core/config/app-config.service';
import {
  AuditPage,
  CreateTenantInput,
  CreatedTenant,
  InviteLink,
  PlatformAuditRow,
  PlatformReferenceData,
  TenantDetail,
  TenantListPage,
  TenantListQuery,
  TenantSettings,
  TenantStatusAction,
  TenantStatusChange,
} from '../domain/tenant.models';
import { TenantsRepository } from '../domain/tenants.repository';

@Injectable()
export class ApiTenantsRepository extends TenantsRepository {
  private readonly http = inject(HttpClient);
  private readonly base = inject(AppConfigService).config.api.baseUrl;

  referenceData(): Observable<PlatformReferenceData> {
    return this.http.get<PlatformReferenceData>(`${this.base}/reference-data`);
  }

  list(query: TenantListQuery): Observable<TenantListPage> {
    let params = new HttpParams().set('page', query.page).set('pageSize', query.pageSize);
    if (query.search.trim()) params = params.set('search', query.search.trim());
    if (query.status) params = params.set('status', query.status);
    return this.http.get<TenantListPage>(`${this.base}/tenants`, { params });
  }

  firmCodeAvailable(firmCode: string): Observable<{ available: boolean; problems: string[] }> {
    return this.http.get<{ available: boolean; problems: string[] }>(
      `${this.base}/tenants/firm-code-available`,
      { params: { firmCode } },
    );
  }

  create(input: CreateTenantInput): Observable<CreatedTenant> {
    return this.http.post<CreatedTenant>(`${this.base}/tenants`, input);
  }

  detail(id: string): Observable<TenantDetail> {
    return this.http.get<TenantDetail>(`${this.base}/tenants/${id}`);
  }

  update(id: string, version: number, settings: TenantSettings): Observable<TenantDetail> {
    return this.http.put<TenantDetail>(`${this.base}/tenants/${id}/settings`, {
      ...settings,
      version,
    });
  }

  resendInvite(id: string): Observable<InviteLink> {
    return this.http
      .post<{ invite: InviteLink }>(`${this.base}/tenants/${id}/invite`, {})
      .pipe(map((r) => r.invite));
  }

  setStatus(id: string, action: TenantStatusAction, reason: string): Observable<TenantStatusChange> {
    return this.http.post<TenantStatusChange>(`${this.base}/tenants/${id}/${action}`, { reason });
  }

  audit(id: string, page: number, pageSize: number): Observable<AuditPage<PlatformAuditRow>> {
    return this.http.get<AuditPage<PlatformAuditRow>>(`${this.base}/tenants/${id}/audit`, {
      params: { page, pageSize },
    });
  }
}
