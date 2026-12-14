import { Provider } from '@angular/core';
import { provideRepository } from '../../core/config/repository-provider';
import { ApiAgentRepository } from './data/api-agent.repository';
import { AgentRepository } from './domain/agent.repository';

export const agentsProviders: Provider[] = [
  // The agents master only exists against the backend (no mock).
  provideRepository(AgentRepository, 'agents', null, ApiAgentRepository),
];
