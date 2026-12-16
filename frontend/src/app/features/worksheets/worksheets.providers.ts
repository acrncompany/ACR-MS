import { Provider } from '@angular/core';
import { agentsProviders } from '../agents/agents.providers';
import { clientsProviders } from '../clients/clients.providers';
import { worksProviders } from '../works/works.providers';
import { ApiWorksheetRepository } from './data/api-worksheet.repository';
import { WorksheetRepository } from './domain/worksheet.repository';
import { WorksheetContext } from './presentation/worksheet.context';

/** Work sheets read the client, agent and works masters, so their repositories come along. */
export const worksheetsProviders: Provider[] = [
  ...clientsProviders,
  ...agentsProviders,
  ...worksProviders,
  // Work sheets only exist against the backend.
  { provide: WorksheetRepository, useClass: ApiWorksheetRepository },
  WorksheetContext,
];
