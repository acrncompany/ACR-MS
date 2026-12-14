import { Module } from '@nestjs/common';
import { PrismaCodeFormatsRepository } from './data/prisma-code-formats.repository.js';
import { CodeFormatsRepository } from './domain/code-formats.repository.js';
import { AuditModule } from '../audit/audit.module.js';
import {
  ListCodeFormatsUseCase,
  ResetCodeFormatUseCase,
  SaveCodeFormatUseCase,
} from './domain/code-formats.use-cases.js';
import { CodeFormatsController } from './presentation/code-formats.controller.js';

@Module({
  imports: [AuditModule],
  controllers: [CodeFormatsController],
  providers: [
    { provide: CodeFormatsRepository, useClass: PrismaCodeFormatsRepository },
    ListCodeFormatsUseCase,
    SaveCodeFormatUseCase,
    ResetCodeFormatUseCase,
  ],
})
export class CodeFormatsModule {}
