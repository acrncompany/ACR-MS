import { Injectable } from '@nestjs/common';
import { issueCode } from '../../../core/codes/code-sequence.js';
import { mapIntegrityError } from '../../../core/database/db-errors.js';
import { PrismaService, type TenantTransaction } from '../../../core/database/prisma.service.js';
import { ConflictError } from '../../../core/errors/app-error.js';
import { RecordAuditUseCase } from '../../audit/domain/record-audit.use-case.js';
import {
  EMPTY_APPROVAL,
  EMPTY_DELIVERY,
  EMPTY_FILING,
  EMPTY_TAX,
  emptyCompletion,
} from '../domain/worksheet.factory.js';
import {
  Completion,
  HistoryChange,
  HistoryEntry,
  HistoryKind,
  OfficeApproval,
  PendingBill,
  WorkSheet,
} from '../domain/worksheet.types.js';
import {
  LoadedSheet,
  NewSheet,
  SheetAuditSpec,
  SheetScope,
  WorksheetsRepository,
} from '../domain/worksheets.repository.js';

const ERRORS = {
  unique: 'This work sheet already exists',
  reference: 'Unknown client, agent, work or person',
};

const INCLUDE = {
  works: {
    select: { workId: true },
    orderBy: [{ sortOrder: 'asc' as const }, { createdAt: 'asc' as const }],
  },
  history: { orderBy: [{ createdAt: 'asc' as const }, { id: 'asc' as const }] },
};

type Json = Record<string, unknown>;

/** A DATE column as YYYY-MM-DD ('' when empty). */
const day = (d: Date | null): string => (d ? d.toISOString().slice(0, 10) : '');
const toDate = (s: string): Date | null => (s ? new Date(`${s}T00:00:00.000Z`) : null);
const toNumber = (d: { toString(): string } | null): number | null =>
  d === null ? null : Number(d.toString());
/** Money goes to the database as a decimal string (never a float). */
const money = (n: number | null): string | null => (n === null ? null : n.toFixed(2));
const obj = (value: unknown): Json =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {};
const list = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);

interface Row {
  id: string;
  code: string;
  stage: string;
  createdBy: string;
  clientId: string;
  agentId: string | null;
  receivedDate: Date | null;
  assignDate: Date | null;
  targetDate: Date | null;
  mobile: string;
  others: string;
  contacts: unknown;
  requirements: unknown;
  pendingBills: unknown;
  documents: unknown;
  returned: unknown;
  assignedById: string | null;
  assignedOpsId: string | null;
  assignedTlId: string | null;
  assignedTmId: string | null;
  filing: unknown;
  tax: unknown;
  taxAmount: { toString(): string } | null;
  completion: unknown;
  officeApproval: unknown;
  delivery: unknown;
  invoiceAmount: { toString(): string } | null;
  receiptAmount: { toString(): string } | null;
  reworkCount: number;
  closedAt: Date | null;
  branchId: string;
  updatedAt: Date;
  works: { workId: string }[];
  history: {
    id: string;
    createdAt: Date;
    userId: string;
    userName: string;
    role: string;
    kind: string;
    label: string;
    fromStage: string | null;
    toStage: string | null;
    comment: string;
    changes: unknown;
  }[];
}

function toSheet(row: Row): WorkSheet {
  const completion = obj(row.completion) as Partial<Completion>;
  return {
    id: row.id,
    workNo: row.code,
    stage: row.stage,
    createdById: row.createdBy,
    receivedDate: day(row.receivedDate),
    assignDate: day(row.assignDate),
    targetDate: day(row.targetDate),
    agentId: row.agentId ?? '',
    mobile: row.mobile,
    others: row.others,
    contacts: list(row.contacts),
    assignedById: row.assignedById,
    assignedOpsId: row.assignedOpsId,
    assignedTlId: row.assignedTlId,
    assignedTmId: row.assignedTmId,
    clientId: row.clientId,
    workIds: row.works.map((w) => w.workId),
    requirements: list(row.requirements),
    pendingBills: list<{ ref: string; amount: string | null }>(row.pendingBills).map((b) => ({
      ref: b.ref,
      amount: b.amount === null || b.amount === undefined ? null : Number(b.amount),
    })),
    documents: list(row.documents),
    returned: list(row.returned),
    filing: { ...EMPTY_FILING, ...obj(row.filing) },
    tax: { ...EMPTY_TAX, ...obj(row.tax), amount: toNumber(row.taxAmount) },
    completion: { ...emptyCompletion([]), ...completion },
    officeApproval: { ...EMPTY_APPROVAL, ...(obj(row.officeApproval) as Partial<OfficeApproval>) },
    delivery: {
      ...EMPTY_DELIVERY,
      ...obj(row.delivery),
      invoiceAmount: toNumber(row.invoiceAmount),
      receiptAmount: toNumber(row.receiptAmount),
    },
    reworkCount: row.reworkCount,
    closedAt: row.closedAt ? row.closedAt.toISOString() : '',
    history: row.history.map((h): HistoryEntry => ({
      id: h.id,
      at: h.createdAt.toISOString(),
      userId: h.userId,
      userName: h.userName,
      role: h.role,
      kind: h.kind as HistoryKind,
      label: h.label,
      fromStage: h.fromStage,
      toStage: h.toStage,
      comment: h.comment,
      changes: list<HistoryChange>(h.changes),
    })),
  };
}

/** The columns of a sheet (everything but id, code, works and history). */
function toColumns(sheet: WorkSheet, branchId: string) {
  const { amount: taxAmount, ...tax } = sheet.tax;
  const { invoiceAmount, receiptAmount, ...delivery } = sheet.delivery;
  return {
    branchId,
    stage: sheet.stage,
    clientId: sheet.clientId,
    agentId: sheet.agentId || null,
    receivedDate: toDate(sheet.receivedDate),
    assignDate: toDate(sheet.assignDate),
    targetDate: toDate(sheet.targetDate),
    mobile: sheet.mobile,
    others: sheet.others,
    contacts: sheet.contacts as unknown as Json[],
    requirements: sheet.requirements,
    pendingBills: sheet.pendingBills.map((b: PendingBill) => ({
      ref: b.ref,
      amount: money(b.amount),
    })),
    documents: sheet.documents as unknown as Json[],
    returned: sheet.returned as unknown as Json[],
    assignedById: sheet.assignedById,
    assignedOpsId: sheet.assignedOpsId,
    assignedTlId: sheet.assignedTlId,
    assignedTmId: sheet.assignedTmId,
    filing: sheet.filing as unknown as Json,
    tax: tax as unknown as Json,
    taxAmount: money(taxAmount),
    completion: sheet.completion as unknown as Json,
    officeApproval: sheet.officeApproval as unknown as Json,
    delivery: delivery as unknown as Json,
    invoiceAmount: money(invoiceAmount),
    receiptAmount: money(receiptAmount),
    reworkCount: sheet.reworkCount,
    closedAt: sheet.closedAt ? new Date(sheet.closedAt) : null,
  };
}

@Injectable()
export class PrismaWorksheetsRepository extends WorksheetsRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: RecordAuditUseCase,
  ) {
    super();
  }

  async list(scope: SheetScope): Promise<WorkSheet[]> {
    const ids = scope.participantIds;
    const where = {
      deletedAt: null,
      ...(ids
        ? {
            OR: [
              { createdBy: { in: ids } },
              { assignedOpsId: { in: ids } },
              { assignedTlId: { in: ids } },
              { assignedTmId: { in: ids } },
              ...(scope.openStages.length ? [{ stage: { in: scope.openStages } }] : []),
            ],
          }
        : {}),
    };
    const rows = await this.prisma.client.workSheet.findMany({
      where,
      include: INCLUDE,
      orderBy: [{ createdAt: 'desc' }],
      take: 2000,
    });
    return rows.map((r) => toSheet(r as unknown as Row));
  }

  async findById(id: string): Promise<LoadedSheet | null> {
    const row = await this.prisma.client.workSheet.findFirst({
      where: { id, deletedAt: null },
      include: INCLUDE,
    });
    return row
      ? { sheet: toSheet(row as unknown as Row), branchId: row.branchId, version: row.updatedAt }
      : null;
  }

  async create(input: NewSheet, audit: SheetAuditSpec): Promise<WorkSheet> {
    const { sheet, branchId } = input;
    try {
      return await this.prisma.tx(async (tx) => {
        // The Work No. is issued INSIDE this transaction: one atomic increment, never count + 1.
        const code = await issueCode(tx, 'worksheet');
        const created = await tx.workSheet.create({
          data: { ...toColumns(sheet, branchId), code, createdBy: sheet.createdById } as never,
          select: { id: true },
        });
        await this.writeWorks(tx, created.id, sheet.workIds, audit.userId);
        await this.writeHistory(tx, created.id, sheet.history);
        await this.audit.executeIn(tx, {
          ...audit,
          entity: 'worksheet',
          entityId: created.id,
          changes: { code, ...audit.changes },
        });
        return this.load(tx, created.id);
      });
    } catch (error) {
      return mapIntegrityError(error, ERRORS);
    }
  }

  async save(
    loaded: LoadedSheet,
    sheet: WorkSheet,
    branchId: string,
    historyFrom: number,
    audit: SheetAuditSpec,
  ): Promise<WorkSheet> {
    const id = loaded.sheet.id;
    try {
      return await this.prisma.tx(async (tx) => {
        // Optimistic lock: refuse when someone changed the sheet since it was read.
        const { count } = await tx.workSheet.updateMany({
          where: { id, deletedAt: null, updatedAt: loaded.version },
          data: { ...toColumns(sheet, branchId), updatedBy: audit.userId } as never,
        });
        if (!count) {
          throw new ConflictError(
            'This work sheet was changed by someone else meanwhile. Reload it and try again.',
          );
        }
        if (JSON.stringify(sheet.workIds) !== JSON.stringify(loaded.sheet.workIds)) {
          await tx.workSheetWork.deleteMany({ where: { workSheetId: id } });
          await this.writeWorks(tx, id, sheet.workIds, audit.userId);
          audit.changes = {
            ...audit.changes,
            works: { from: loaded.sheet.workIds, to: sheet.workIds },
          };
        }
        await this.writeHistory(tx, id, sheet.history.slice(historyFrom));
        await this.audit.executeIn(tx, { ...audit, entity: 'worksheet', entityId: id });
        return this.load(tx, id);
      });
    } catch (error) {
      return mapIntegrityError(error, ERRORS);
    }
  }

  async appendHistory(id: string, entry: HistoryEntry, audit: SheetAuditSpec): Promise<void> {
    await this.prisma.tx(async (tx) => {
      await this.writeHistory(tx, id, [entry]);
      await this.audit.executeIn(tx, { ...audit, entity: 'worksheet', entityId: id });
    });
  }

  countTouchedBy(userId: string): Promise<number> {
    return this.prisma.client.workSheet.count({
      where: {
        OR: [
          { createdBy: userId },
          { updatedBy: userId },
          { assignedById: userId },
          { assignedOpsId: userId },
          { assignedTlId: userId },
          { assignedTmId: userId },
        ],
      },
    });
  }

  private async load(tx: TenantTransaction, id: string): Promise<WorkSheet> {
    const row = await tx.workSheet.findFirstOrThrow({ where: { id }, include: INCLUDE });
    return toSheet(row as unknown as Row);
  }

  private async writeWorks(
    tx: TenantTransaction,
    workSheetId: string,
    workIds: string[],
    userId: string,
  ): Promise<void> {
    if (!workIds.length) return;
    await tx.workSheetWork.createMany({
      data: workIds.map((workId, sortOrder) => ({
        workSheetId,
        workId,
        sortOrder,
        createdBy: userId,
      })) as never,
    });
  }

  private async writeHistory(
    tx: TenantTransaction,
    workSheetId: string,
    entries: HistoryEntry[],
  ): Promise<void> {
    if (!entries.length) return;
    await tx.workSheetHistory.createMany({
      data: entries.map((h) => ({
        workSheetId,
        userId: h.userId,
        userName: h.userName,
        role: h.role,
        kind: h.kind,
        label: h.label,
        fromStage: h.fromStage,
        toStage: h.toStage,
        comment: h.comment,
        changes: h.changes as unknown as Json[],
        createdAt: new Date(h.at),
      })) as never,
    });
  }
}
