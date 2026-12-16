import { Injectable } from '@nestjs/common';
import { NotFoundError } from '../../../core/errors/app-error.js';
import type { Actor } from '../../access/domain/actor.js';
import { AgentInput, AgentOption, AgentPage, AgentQuery, AgentRecord } from './agent.records.js';
import { AgentsRepository } from './agents.repository.js';

@Injectable()
export class ListAgentsUseCase {
  constructor(private readonly agents: AgentsRepository) {}

  execute(query: AgentQuery): Promise<AgentPage> {
    return this.agents.list(query);
  }
}

@Injectable()
export class ListAgentOptionsUseCase {
  constructor(private readonly agents: AgentsRepository) {}

  execute(): Promise<AgentOption[]> {
    return this.agents.options();
  }
}

@Injectable()
export class PeekAgentCodeUseCase {
  constructor(private readonly agents: AgentsRepository) {}

  async execute(): Promise<{ code: string }> {
    return { code: await this.agents.peekNextCode() };
  }
}

@Injectable()
export class CreateAgentUseCase {
  constructor(private readonly agents: AgentsRepository) {}

  execute(actor: Actor, input: AgentInput): Promise<AgentRecord> {
    return this.agents.create(input, {
      action: 'agent.create',
      userId: actor.userId,
      changes: { name: input.name },
    });
  }
}

@Injectable()
export class UpdateAgentUseCase {
  constructor(private readonly agents: AgentsRepository) {}

  async execute(actor: Actor, id: string, input: AgentInput): Promise<AgentRecord> {
    const updated = await this.agents.update(id, input, {
      action: 'agent.update',
      userId: actor.userId,
      changes: {},
    });
    if (!updated) throw new NotFoundError('Agent not found');
    return updated;
  }
}
