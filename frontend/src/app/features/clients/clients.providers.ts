import { Provider } from '@angular/core';
import { ApiClientRepository } from './data/api-client.repository';
import { ClientRepository } from './domain/client.repository';

export const clientsProviders: Provider[] = [
  // The client master only exists against the backend.
  { provide: ClientRepository, useClass: ApiClientRepository },
];
