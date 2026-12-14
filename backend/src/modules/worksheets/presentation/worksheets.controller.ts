import { Body, Controller, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import { ZodValidationPipe } from '../../../core/validation/zod-validation.pipe.js';
import type { Actor } from '../../access/domain/actor.js';
import {
  CurrentActor,
  RequireAnyPermission,
  RequirePermission,
} from '../../access/presentation/permissions.js';
import {
  CreateWorksheetUseCase,
  GetWorkflowUseCase,
  ListAssigneesUseCase,
  ListWorksheetsUseCase,
  LogWorksheetCredentialRevealUseCase,
  PerformWorksheetActionUseCase,
  ReassignWorksheetUseCase,
  RetargetWorksheetUseCase,
  SaveWorksheetUseCase,
} from '../domain/worksheets.use-cases.js';
import {
  actionKeySchema,
  actionSchema,
  createWorksheetSchema,
  credentialRevealSchema,
  reassignSchema,
  retargetSchema,
  saveWorksheetSchema,
  type ActionDto,
  type CreateWorksheetDto,
  type CredentialRevealDto,
  type ReassignDto,
  type RetargetDto,
  type SaveWorksheetDto,
} from './worksheets.dto.js';

const idParam = new ZodValidationPipe(z.string().uuid());

/** Every stage permission: saving or acting needs one of them; the engine decides the rest. */
const STAGE_PERMISSIONS = [
  'worksheet.create',
  'worksheet.assign',
  'worksheet.plan',
  'worksheet.allocate',
  'worksheet.execute',
  'worksheet.finalize',
  'worksheet.document',
  'worksheet.approve',
  'worksheet.deliver',
];

/**
 * Work sheets. Every route re-checks on the server what the UI only mirrors: hierarchy
 * visibility (a hidden sheet answers 404), the stage permission, whose sheet it is, the required
 * fields and who may be assigned. History is append-only.
 */
@Controller('worksheets')
export class WorksheetsController {
  constructor(
    private readonly workflow: GetWorkflowUseCase,
    private readonly listSheets: ListWorksheetsUseCase,
    private readonly assignees: ListAssigneesUseCase,
    private readonly createSheet: CreateWorksheetUseCase,
    private readonly saveSheet: SaveWorksheetUseCase,
    private readonly perform: PerformWorksheetActionUseCase,
    private readonly reassignSheet: ReassignWorksheetUseCase,
    private readonly retargetSheet: RetargetWorksheetUseCase,
    private readonly credentialReveal: LogWorksheetCredentialRevealUseCase,
  ) {}

  /** The stages, actions, sections and pick-lists (the UI renders from this). */
  @RequirePermission('worksheet.view')
  @Get('workflow')
  getWorkflow() {
    return this.workflow.execute();
  }

  /** People the caller may assign, per slot (ops, tl, tm). Fixed path, before ':id'. */
  @RequirePermission('worksheet.view')
  @Get('assignees')
  getAssignees(@CurrentActor() actor: Actor) {
    return this.assignees.execute(actor);
  }

  /** Every sheet the caller may see, with the names of the people on them. */
  @RequirePermission('worksheet.view')
  @Get()
  list(@CurrentActor() actor: Actor) {
    return this.listSheets.execute(actor);
  }

  @RequirePermission('worksheet.create')
  @Post()
  @HttpCode(201)
  create(
    @Body(new ZodValidationPipe(createWorksheetSchema)) body: CreateWorksheetDto,
    @CurrentActor() actor: Actor,
  ) {
    return this.createSheet.execute(actor, body);
  }

  @RequireAnyPermission(...STAGE_PERMISSIONS)
  @Patch(':id')
  save(
    @Param('id', idParam) id: string,
    @Body(new ZodValidationPipe(saveWorksheetSchema)) body: SaveWorksheetDto,
    @CurrentActor() actor: Actor,
  ) {
    return this.saveSheet.execute(actor, id, body);
  }

  @RequireAnyPermission(...STAGE_PERMISSIONS)
  @Post(':id/actions/:action')
  @HttpCode(200)
  act(
    @Param('id', idParam) id: string,
    @Param('action', new ZodValidationPipe(actionKeySchema)) action: string,
    @Body(new ZodValidationPipe(actionSchema)) body: ActionDto,
    @CurrentActor() actor: Actor,
  ) {
    return this.perform.execute(actor, id, action, body);
  }

  @RequirePermission('worksheet.reassign')
  @Post(':id/reassign')
  @HttpCode(200)
  reassign(
    @Param('id', idParam) id: string,
    @Body(new ZodValidationPipe(reassignSchema)) body: ReassignDto,
    @CurrentActor() actor: Actor,
  ) {
    return this.reassignSheet.execute(actor, id, body);
  }

  @RequirePermission('worksheet.retarget')
  @Post(':id/retarget')
  @HttpCode(200)
  retarget(
    @Param('id', idParam) id: string,
    @Body(new ZodValidationPipe(retargetSchema)) body: RetargetDto,
    @CurrentActor() actor: Actor,
  ) {
    return this.retargetSheet.execute(actor, id, body);
  }

  /** Notes in the sheet's history that a client credential was opened from it. */
  @RequirePermission('clients.reveal_credentials')
  @Post(':id/credential-reveals')
  @HttpCode(204)
  async logReveal(
    @Param('id', idParam) id: string,
    @Body(new ZodValidationPipe(credentialRevealSchema)) body: CredentialRevealDto,
    @CurrentActor() actor: Actor,
  ): Promise<void> {
    await this.credentialReveal.execute(actor, id, body.fieldLabel);
  }
}
