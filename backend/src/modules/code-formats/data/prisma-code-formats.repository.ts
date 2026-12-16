import { Injectable } from '@nestjs/common';
import {
  CODE_KINDS,
  defaultCodeFormat,
  peekNextCode,
  resolveCodeFormat,
  type CodeKind,
} from '../../../core/codes/code-sequence.js';
import type { TenantTransaction } from '../../../core/database/prisma.service.js';
import { PrismaService } from '../../../core/database/prisma.service.js';
import { ValidationError } from '../../../core/errors/app-error.js';
import { RecordAuditUseCase } from '../../audit/domain/record-audit.use-case.js';
import {
  CodeFormatAudit,
  CodeFormatsRepository,
  KindFormatState,
} from '../domain/code-formats.repository.js';

async function stateOf(tx: TenantTransaction, kind: CodeKind): Promise<KindFormatState> {
  const [format, base, nextCode] = await Promise.all([
    resolveCodeFormat(tx, kind),
    defaultCodeFormat(tx, kind),
    peekNextCode(tx, kind),
  ]);
  return {
    prefix: format.prefix,
    digits: format.pad,
    custom: format.custom,
    defaultPrefix: base.prefix,
    defaultDigits: base.pad,
    nextCode,
  };
}

@Injectable()
export class PrismaCodeFormatsRepository extends CodeFormatsRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: RecordAuditUseCase,
  ) {
    super();
  }

  states(): Promise<Record<CodeKind, KindFormatState>> {
    return this.prisma.tx(async (tx) => {
      const result = {} as Record<CodeKind, KindFormatState>;
      for (const kind of CODE_KINDS) result[kind] = await stateOf(tx, kind);
      return result;
    });
  }

  save(
    kind: CodeKind,
    prefix: string,
    digits: number,
    audit: CodeFormatAudit,
  ): Promise<KindFormatState> {
    return this.prisma.tx(async (tx) => {
      const before = await resolveCodeFormat(tx, kind);
      await tx.$executeRaw`
        INSERT INTO code_formats ("tenantId", kind, prefix, digits, "createdBy")
        VALUES (app_current_tenant(), ${kind}, ${prefix}, ${digits}, ${audit.userId}::uuid)
        ON CONFLICT ("tenantId", kind)
        DO UPDATE SET prefix = EXCLUDED.prefix, digits = EXCLUDED.digits, "updatedAt" = now()`;
      const after = await resolveCodeFormat(tx, kind);
      // Two kinds with the same prefix would make codes look alike (EMP-0001 twice).
      for (const other of CODE_KINDS) {
        if (other === kind) continue;
        if ((await resolveCodeFormat(tx, other)).prefix === after.prefix) {
          throw new ValidationError(
            `The prefix "${after.prefix}" is already used by another code format`,
            'CODE_PREFIX_IN_USE',
          );
        }
      }
      await this.audit.executeIn(tx, {
        action: audit.action,
        entity: 'code_format',
        userId: audit.userId,
        changes: {
          kind,
          prefix: { from: before.prefix, to: after.prefix },
          digits: { from: before.pad, to: after.pad },
        },
      });
      return stateOf(tx, kind);
    });
  }

  reset(kind: CodeKind, audit: CodeFormatAudit): Promise<KindFormatState> {
    return this.prisma.tx(async (tx) => {
      const before = await resolveCodeFormat(tx, kind);
      await tx.$executeRaw`DELETE FROM code_formats WHERE kind = ${kind}`;
      const after = await resolveCodeFormat(tx, kind);
      for (const other of CODE_KINDS) {
        if (other === kind) continue;
        if ((await resolveCodeFormat(tx, other)).prefix === after.prefix) {
          throw new ValidationError(
            `The default prefix "${after.prefix}" is already used by another code format`,
            'CODE_PREFIX_IN_USE',
          );
        }
      }
      await this.audit.executeIn(tx, {
        action: audit.action,
        entity: 'code_format',
        userId: audit.userId,
        changes: {
          kind,
          prefix: { from: before.prefix, to: after.prefix },
          digits: { from: before.pad, to: after.pad },
        },
      });
      return stateOf(tx, kind);
    });
  }
}
