import { Provider } from '@angular/core';
import { ApiAuditRepository } from './data/api-audit.repository';
import { AuditRepository } from './domain/audit.repository';

export const auditProviders: Provider[] = [{ provide: AuditRepository, useClass: ApiAuditRepository }];
