import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ZodValidationPipe } from '../../../core/validation/zod-validation.pipe.js';
import type { Actor } from '../../access/domain/actor.js';
import { CurrentActor, RequirePermission } from '../../access/presentation/permissions.js';
import {
  CreateAgentUseCase,
  ListAgentOptionsUseCase,
  ListAgentsUseCase,
  PeekAgentCodeUseCase,
  UpdateAgentUseCase,
} from '../domain/agents.use-cases.js';
import {
  agentSchema,
  listAgentsQuerySchema,
  type AgentDto,
  type ListAgentsQuery,
} from './agents.dto.js';

/**
 * Agents master (who refers work to the company). Same permissions as the client master (`clients.view` reads, `clients.create` writes).
 */
@Controller('agents')
export class AgentsController {
  constructor(
    private readonly listAgents: ListAgentsUseCase,
    private readonly listOptions: ListAgentOptionsUseCase,
    private readonly createAgent: CreateAgentUseCase,
    private readonly updateAgent: UpdateAgentUseCase,
    private readonly peekCode: PeekAgentCodeUseCase,
  ) {}

  @RequirePermission('clients.view')
  @Get()
  list(@Query(new ZodValidationPipe(listAgentsQuerySchema)) query: ListAgentsQuery) {
    return this.listAgents.execute(query);
  }

  /** Fixed paths come before ':id'. Id, code and name of every agent, for dropdowns. */
  @RequirePermission('clients.view')
  @Get('options')
  options() {
    return this.listOptions.execute();
  }

  /** Preview only (the code is issued when the agent is saved). */
  @RequirePermission('clients.create')
  @Get('next-code')
  nextCode() {
    return this.peekCode.execute();
  }

  @RequirePermission('clients.create')
  @Post()
  @HttpCode(201)
  create(
    @Body(new ZodValidationPipe(agentSchema)) body: AgentDto,
    @CurrentActor() actor: Actor,
  ) {
    return this.createAgent.execute(actor, body);
  }

  @RequirePermission('clients.create')
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(agentSchema)) body: AgentDto,
    @CurrentActor() actor: Actor,
  ) {
    return this.updateAgent.execute(actor, id, body);
  }
}
