import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { ClientsModule } from '../clients/clients.module.js';
import { OrganizationModule } from '../organization/organization.module.js';
import { PeopleModule } from '../people/people.module.js';
import { UserModule } from '../user/user.module.js';
import { WorksheetsModule } from '../worksheets/worksheets.module.js';
import { PrismaStaffRepository } from './data/prisma-staff.repository.js';
import { StaffRepository } from './domain/staff.repository.js';
import {
  ChangeStaffUsernameUseCase,
  CreateStaffUseCase,
  DeleteStaffUseCase,
  GetStaffUseCase,
  ListAssignableStaffUseCase,
  ListCreatablePositionsUseCase,
  ListResettableStaffUseCase,
  ListStaffUseCase,
  PasswordResetScope,
  ResetStaffPasswordUseCase,
  SetStaffActiveUseCase,
  StaffScope,
  UpdateStaffUseCase,
} from './domain/staff.use-cases.js';
import { StaffController } from './presentation/staff.controller.js';

@Module({
  imports: [
    AuditModule,
    AuthModule,
    ClientsModule,
    OrganizationModule,
    PeopleModule,
    UserModule,
    WorksheetsModule,
  ],
  controllers: [StaffController],
  providers: [
    { provide: StaffRepository, useClass: PrismaStaffRepository },
    StaffScope,
    ListStaffUseCase,
    GetStaffUseCase,
    ListAssignableStaffUseCase,
    ListCreatablePositionsUseCase,
    CreateStaffUseCase,
    PasswordResetScope,
    ListResettableStaffUseCase,
    ChangeStaffUsernameUseCase,
    UpdateStaffUseCase,
    SetStaffActiveUseCase,
    DeleteStaffUseCase,
    ResetStaffPasswordUseCase,
  ],
})
export class StaffModule {}
