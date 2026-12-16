import { Observable } from 'rxjs';
import { PlatformAuditFilters, PlatformAuditQuery, PlatformAuditResult } from './audit.models';

/** The platform-wide audit log (read-only). */
export abstract class AuditRepository {
  abstract list(query: PlatformAuditQuery): Observable<PlatformAuditResult>;
  abstract filters(): Observable<PlatformAuditFilters>;
}
