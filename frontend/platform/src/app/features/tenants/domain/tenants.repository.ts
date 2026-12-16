import { Observable } from 'rxjs';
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
} from './tenant.models';

/** Tenant administration on the platform API. */
export abstract class TenantsRepository {
  abstract referenceData(): Observable<PlatformReferenceData>;
  abstract list(query: TenantListQuery): Observable<TenantListPage>;
  abstract firmCodeAvailable(
    firmCode: string,
  ): Observable<{ available: boolean; problems: string[] }>;
  /** The invite link is in the result ONCE. */
  abstract create(input: CreateTenantInput): Observable<CreatedTenant>;
  abstract detail(id: string): Observable<TenantDetail>;
  /** 409 STALE_TENANT when someone saved since `version` was loaded. */
  abstract update(id: string, version: number, settings: TenantSettings): Observable<TenantDetail>;
  abstract resendInvite(id: string): Observable<InviteLink>;
  abstract setStatus(
    id: string,
    action: TenantStatusAction,
    reason: string,
  ): Observable<TenantStatusChange>;
  abstract audit(id: string, page: number, pageSize: number): Observable<AuditPage<PlatformAuditRow>>;
}
