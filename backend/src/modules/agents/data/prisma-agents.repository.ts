import { Injectable } from '@nestjs/common';
import { issueCode, peekNextCode } from '../../../core/codes/code-sequence.js';
import { mapIntegrityError } from '../../../core/database/db-errors.js';
import { PrismaService } from '../../../core/database/prisma.service.js';
import { RecordAuditUseCase } from '../../audit/domain/record-audit.use-case.js';
import {
  AgentAuditSpec,
  AgentInput,
  AgentOption,
  AgentPage,
  AgentQuery,
  AgentRecord,
} from '../domain/agent.records.js';
import { AgentsRepository } from '../domain/agents.repository.js';

const SELECT = {
  id: true,
  code: true,
  name: true,
  address: true,
  phone: true,
  email: true,
} as const;

const REFERENCE_ERRORS = { unique: 'This agent already exists', reference: 'Unknown reference' };

@Injectable()
export class PrismaAgentsRepository extends AgentsRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: RecordAuditUseCase,
  ) {
    super();
  }

  async list(query: AgentQuery): Promise<AgentPage> {
    const contains = (q: string) => ({ contains: q, mode: 'insensitive' as const });
    const where = {
      deletedAt: null,
      ...(query.q
        ? {
            OR: [
              { name: contains(query.q) },
              { code: contains(query.q) },
              { phone: contains(query.q) },
              { email: contains(query.q) },
            ],
          }
        : {}),
    };
    const [total, items] = await Promise.all([
      this.prisma.client.agent.count({ where }),
      this.prisma.client.agent.findMany({
        where,
        select: SELECT,
        orderBy: [{ code: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return { items, total, page: query.page, pageSize: query.pageSize };
  }

  async options(): Promise<AgentOption[]> {
    return this.prisma.client.agent.findMany({
      where: { deletedAt: null },
      select: { id: true, code: true, name: true },
      orderBy: [{ name: 'asc' }, { code: 'asc' }],
      take: 2000,
    });
  }

  peekNextCode(): Promise<string> {
    return this.prisma.tx((tx) => peekNextCode(tx, 'agent'));
  }

  async create(input: AgentInput, audit: AgentAuditSpec): Promise<AgentRecord> {
    try {
      return await this.prisma.tx(async (tx) => {
        // The code is issued INSIDE this transaction: one atomic increment, never count + 1.
        const code = await issueCode(tx, 'agent');
        const created = await tx.agent.create({
          data: { code, ...input, createdBy: audit.userId } as never,
          select: SELECT,
        });
        await this.audit.executeIn(tx, {
          ...audit,
          entity: 'agent',
          entityId: created.id,
          changes: { code, ...audit.changes },
        });
        return created;
      });
    } catch (error) {
      return mapIntegrityError(error, REFERENCE_ERRORS);
    }
  }

  async update(id: string, input: AgentInput, audit: AgentAuditSpec): Promise<AgentRecord | null> {
    try {
      return await this.prisma.tx(async (tx) => {
        const current = await tx.agent.findFirst({
          where: { id, deletedAt: null },
          select: SELECT,
        });
        if (!current) return null;
        const updated = await tx.agent.update({ where: { id }, data: input, select: SELECT });
        // Only the fields that really changed go in the audit row.
        const changes: Record<string, unknown> = { code: current.code };
        for (const key of ['name', 'address', 'phone', 'email'] as const) {
          if (current[key] !== updated[key]) changes[key] = { from: current[key], to: updated[key] };
        }
        await this.audit.executeIn(tx, { ...audit, entity: 'agent', entityId: id, changes });
        return updated;
      });
    } catch (error) {
      return mapIntegrityError(error, REFERENCE_ERRORS);
    }
  }
}
