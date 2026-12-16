import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { ClientsModule } from '../clients/clients.module.js';
import { UserModule } from '../user/user.module.js';
import { PrismaWorksheetsRepository } from './data/prisma-worksheets.repository.js';
import { WorksheetsRepository } from './domain/worksheets.repository.js';
import {
  CountUserWorksheetFootprintUseCase,
  CreateWorksheetUseCase,
  GetWorkflowUseCase,
  ListAssigneesUseCase,
  ListWorksheetsUseCase,
  LogWorksheetCredentialRevealUseCase,
  PerformWorksheetActionUseCase,
  ReassignWorksheetUseCase,
  RetargetWorksheetUseCase,
  SaveWorksheetUseCase,
  WorksheetAccess,
} from './domain/worksheets.use-cases.js';
import { WorksheetsController } from './presentation/worksheets.controller.js';

@Module({
  imports: [AuditModule, ClientsModule, UserModule],
  controllers: [WorksheetsController],
  providers: [
    { provide: WorksheetsRepository, useClass: PrismaWorksheetsRepository },
    WorksheetAccess,
    GetWorkflowUseCase,
    ListWorksheetsUseCase,
    ListAssigneesUseCase,
    CreateWorksheetUseCase,
    SaveWorksheetUseCase,
    PerformWorksheetActionUseCase,
    ReassignWorksheetUseCase,
    RetargetWorksheetUseCase,
    LogWorksheetCredentialRevealUseCase,
    CountUserWorksheetFootprintUseCase,
  ],
  exports: [CountUserWorksheetFootprintUseCase],
})
export class WorksheetsModule {}
