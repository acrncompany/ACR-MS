import { Provider } from '@angular/core';
import { ApiAgentRepository } from './data/api-agent.repository';
import { AgentRepository } from './domain/agent.repository';

export const agentsProviders: Provider[] = [
  // The agents master only exists against the backend.
  { provide: AgentRepository, useClass: ApiAgentRepository },
];
