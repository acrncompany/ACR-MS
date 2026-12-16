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
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { importNames, sendNameTemplate } from '../../../core/spreadsheet/name-sheet.js';
import { ZodValidationPipe } from '../../../core/validation/zod-validation.pipe.js';
import type { Actor } from '../../access/domain/actor.js';
import { CurrentActor, RequirePermission } from '../../access/presentation/permissions.js';
import {
  CreateWorkUseCase,
  ListWorkOptionsUseCase,
  ListWorksUseCase,
  PeekWorkCodeUseCase,
  UpdateWorkUseCase,
} from '../domain/works.use-cases.js';
import {
  createWorkSchema,
  listWorksQuerySchema,
  updateWorkSchema,
  type CreateWorkDto,
  type ListWorksQuery,
  type UpdateWorkDto,
} from './works.dto.js';

/** Works master. Same permissions as the client master it feeds. */
@Controller('works')
export class WorksController {
  constructor(
    private readonly listTypes: ListWorksUseCase,
    private readonly listOptions: ListWorkOptionsUseCase,
    private readonly createType: CreateWorkUseCase,
    private readonly updateType: UpdateWorkUseCase,
    private readonly peekCode: PeekWorkCodeUseCase,
  ) {}

  @RequirePermission('clients.view')
  @Get()
  list(
    @Query(new ZodValidationPipe(listWorksQuerySchema))
    query: ListWorksQuery,
  ) {
    return this.listTypes.execute(query);
  }

  /** Fixed paths come before ':id'. Id, code and name of every work, for dropdowns. */
  @RequirePermission('clients.view')
  @Get('options')
  options() {
    return this.listOptions.execute();
  }

  /** Preview only (the code is issued when the type is saved). Fixed path, before ':id'. */
  @RequirePermission('clients.create')
  @Get('next-code')
  nextCode() {
    return this.peekCode.execute();
  }

  @RequirePermission('clients.create')
  @Get('import-template')
  async importTemplate(@Res() res: Response): Promise<void> {
    await sendNameTemplate(res, 'works-import-template.xlsx', 'Works', 'TDS');
  }

  /** Excel import: each row goes through the normal create use case (code issued, audited). */
  @RequirePermission('clients.create')
  @Post('import')
  @HttpCode(201)
  importSheet(@Body() body: unknown, @CurrentActor() actor: Actor) {
    return importNames(body, (name) => this.createType.execute(actor, { name }));
  }

  @RequirePermission('clients.create')
  @Post()
  @HttpCode(201)
  create(
    @Body(new ZodValidationPipe(createWorkSchema)) body: CreateWorkDto,
    @CurrentActor() actor: Actor,
  ) {
    return this.createType.execute(actor, body);
  }

  @RequirePermission('clients.create')
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateWorkSchema)) body: UpdateWorkDto,
    @CurrentActor() actor: Actor,
  ) {
    return this.updateType.execute(actor, id, body);
  }
}
