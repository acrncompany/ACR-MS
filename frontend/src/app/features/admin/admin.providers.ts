import { Provider } from '@angular/core';
import { ApiOrganizationRepository } from './data/api-organization.repository';
import { ApiStaffRepository } from './data/api-staff.repository';
import { clientsProviders } from '../clients/clients.providers';
import { OrganizationRepository } from './domain/organization.repository';
import { StaffRepository } from './domain/staff.repository';

// Organization and users (backend API).
export const adminProviders: Provider[] = [
  { provide: OrganizationRepository, useClass: ApiOrganizationRepository },
  { provide: StaffRepository, useClass: ApiStaffRepository },
  // The Password Manager lists clients to open their portal credentials.
  ...clientsProviders,
];
