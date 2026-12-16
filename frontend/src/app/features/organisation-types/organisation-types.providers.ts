import { Provider } from '@angular/core';
import { ApiOrganisationTypeRepository } from './data/api-organisation-type.repository';
import { OrganisationTypeRepository } from './domain/organisation-type.repository';

export const organisationTypesProviders: Provider[] = [
  // The organisation type master only exists against the backend.
  { provide: OrganisationTypeRepository, useClass: ApiOrganisationTypeRepository },
];
