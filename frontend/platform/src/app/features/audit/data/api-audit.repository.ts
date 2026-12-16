import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { AppConfigService } from '../../../../../../src/app/core/config/app-config.service';
import {
  PlatformAuditFilters,
  PlatformAuditQuery,
  PlatformAuditResult,
} from '../domain/audit.models';
import { AuditRepository } from '../domain/audit.repository';

@Injectable()
export class ApiAuditRepository extends AuditRepository {
  private readonly http = inject(HttpClient);
  private readonly base = `${inject(AppConfigService).config.api.baseUrl}/audit`;

  list(query: PlatformAuditQuery): Observable<PlatformAuditResult> {
    let params = new HttpParams().set('page', query.page).set('pageSize', query.pageSize);
    if (query.tenantId) params = params.set('tenantId', query.tenantId);
    if (query.actorId) params = params.set('actorId', query.actorId);
    if (query.action) params = params.set('action', query.action);
    return this.http.get<PlatformAuditResult>(this.base, { params });
  }

  filters(): Observable<PlatformAuditFilters> {
    return this.http.get<PlatformAuditFilters>(`${this.base}/filters`);
  }
}
