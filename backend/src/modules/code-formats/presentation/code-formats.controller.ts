import { Body, Controller, Delete, Get, Param, Put } from '@nestjs/common';
import { ZodValidationPipe } from '../../../core/validation/zod-validation.pipe.js';
import type { Actor } from '../../access/domain/actor.js';
import { CurrentActor, RequirePermission } from '../../access/presentation/permissions.js';
import {
  ListCodeFormatsUseCase,
  ResetCodeFormatUseCase,
  SaveCodeFormatUseCase,
} from '../domain/code-formats.use-cases.js';
import { saveCodeFormatSchema, type SaveCodeFormatDto } from './code-formats.dto.js';

/**
 * Format Config: the prefix and digits of the permanent codes. A change only affects codes issued
 * afterwards; codes already issued never change.
 */
@Controller('code-formats')
export class CodeFormatsController {
  constructor(
    private readonly list: ListCodeFormatsUseCase,
    private readonly save: SaveCodeFormatUseCase,
    private readonly reset: ResetCodeFormatUseCase,
  ) {}

  @RequirePermission('settings.view')
  @Get()
  get() {
    return this.list.execute();
  }

  @RequirePermission('settings.edit')
  @Put(':kind')
  put(
    @Param('kind') kind: string,
    @Body(new ZodValidationPipe(saveCodeFormatSchema)) body: SaveCodeFormatDto,
    @CurrentActor() actor: Actor,
  ) {
    return this.save.execute(actor, kind, body);
  }

  /** Back to the built-in default. */
  @RequirePermission('settings.edit')
  @Delete(':kind')
  del(@Param('kind') kind: string, @CurrentActor() actor: Actor) {
    return this.reset.execute(actor, kind);
  }
}
