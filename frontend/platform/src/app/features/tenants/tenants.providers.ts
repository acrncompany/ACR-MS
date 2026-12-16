import { Provider } from '@angular/core';
import { ApiTenantsRepository } from './data/api-tenants.repository';
import { TenantsRepository } from './domain/tenants.repository';

export const tenantsProviders: Provider[] = [
  { provide: TenantsRepository, useClass: ApiTenantsRepository },
];
