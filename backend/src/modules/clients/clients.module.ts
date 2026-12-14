import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { CredentialsModule } from '../credentials/credentials.module.js';
import { PrismaClientsRepository } from './data/prisma-clients.repository.js';
import { ClientsRepository } from './domain/clients.repository.js';
import {
  CountUserClientFootprintUseCase,
  CreateClientUseCase,
  FindClientBranchUseCase,
  GetClientReferenceDataUseCase,
  GetClientUseCase,
  ListClientsUseCase,
  PeekClientCodeUseCase,
  SetClientActiveUseCase,
  UpdateClientUseCase,
} from './domain/clients.use-cases.js';
import { ClientsController } from './presentation/clients.controller.js';

@Module({
  imports: [AuditModule, CredentialsModule],
  controllers: [ClientsController],
  providers: [
    { provide: ClientsRepository, useClass: PrismaClientsRepository },
    ListClientsUseCase,
    GetClientUseCase,
    GetClientReferenceDataUseCase,
    PeekClientCodeUseCase,
    CreateClientUseCase,
    UpdateClientUseCase,
    SetClientActiveUseCase,
    CountUserClientFootprintUseCase,
    FindClientBranchUseCase,
  ],
  exports: [CountUserClientFootprintUseCase, FindClientBranchUseCase],
})
export class ClientsModule {}
