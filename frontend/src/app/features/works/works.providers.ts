import { Provider } from '@angular/core';
import { ApiWorkRepository } from './data/api-work.repository';
import { WorkRepository } from './domain/work.repository';

export const worksProviders: Provider[] = [
  // The works master only exists against the backend.
  { provide: WorkRepository, useClass: ApiWorkRepository },
];
