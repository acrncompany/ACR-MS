import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { PrismaAgentsRepository } from './data/prisma-agents.repository.js';
import { AgentsRepository } from './domain/agents.repository.js';
import {
  CreateAgentUseCase,
  ListAgentOptionsUseCase,
  ListAgentsUseCase,
  PeekAgentCodeUseCase,
  UpdateAgentUseCase,
} from './domain/agents.use-cases.js';
import { AgentsController } from './presentation/agents.controller.js';

@Module({
  imports: [AuditModule],
  controllers: [AgentsController],
  providers: [
    { provide: AgentsRepository, useClass: PrismaAgentsRepository },
    ListAgentsUseCase,
    ListAgentOptionsUseCase,
    CreateAgentUseCase,
    PeekAgentCodeUseCase,
    UpdateAgentUseCase,
  ],
})
export class AgentsModule {}
