import { Injectable } from '@nestjs/common';
import { issueCode, peekNextCode } from '../../../core/codes/code-sequence.js';
import { mapIntegrityError } from '../../../core/database/db-errors.js';
import { PrismaService, type TenantTransaction } from '../../../core/database/prisma.service.js';
import { ValidationError } from '../../../core/errors/app-error.js';
import { RecordAuditUseCase } from '../../audit/domain/record-audit.use-case.js';
import {
  ClientAuditSpec,
  ClientPage,
  ClientQuery,
  ClientRecord,
  ClientWrite,
  ReferenceData,
} from '../domain/client.records.js';
import { ClientsRepository } from '../domain/clients.repository.js';

const CLIENT_SELECT = {
  id: true,
  clientCode: true,
  branchId: true,
  clientType: true,
  name: true,
  city: true,
  district: true,
  pinCode: true,
  state: true,
  country: true,
  landmark: true,
  email: true,
  phone: true,
  pan: true,
  active: true,
  individual: { select: { dateOfBirth: true } },
  corporate: {
    select: {
      cinFrn: true,
      incorporationDate: true,
      gstin: true,
      organisationType: { select: { key: true, label: true } },
    },
  },
  directors: {
    where: { deletedAt: null },
    select: {
      id: true,
      name: true,
      designation: true,
      mobile: true,
      email: true,
      sortOrder: true,
    },
  },
  laws: { select: { law: { select: { key: true } } } },
} as const;

type Row = {
  id: string;
  clientCode: string;
  branchId: string;
  clientType: 'INDIVIDUAL' | 'CORPORATE';
  name: string;
  city: string | null;
  district: string | null;
  pinCode: number | null;
  state: string | null;
  country: string | null;
  landmark: string | null;
  email: string | null;
  phone: string | null;
  pan: string;
  active: boolean;
  individual: { dateOfBirth: Date | null } | null;
  corporate: {
    cinFrn: string | null;
    incorporationDate: Date | null;
    gstin: string | null;
    organisationType: { key: string; label: string };
  } | null;
  directors: {
    id: string;
    name: string;
    designation: string | null;
    mobile: string | null;
    email: string | null;
    sortOrder: number;
  }[];
  laws: { law: { key: string } }[];
};

const isoDate = (d: Date | null | undefined): string | null =>
  d ? d.toISOString().slice(0, 10) : null;
const toDate = (s: string | null): Date | null => (s ? new Date(`${s}T00:00:00.000Z`) : null);

function toRecord(row: Row): ClientRecord {
  return {
    id: row.id,
    clientCode: row.clientCode,
    branchId: row.branchId,
    clientType: row.clientType === 'INDIVIDUAL' ? 'individual' : 'corporate',
    name: row.name,
    city: row.city,
    district: row.district,
    pinCode: row.pinCode,
    state: row.state,
    country: row.country,
    landmark: row.landmark,
    email: row.email,
    phone: row.phone,
    pan: row.pan,
    dateOfBirth: isoDate(row.individual?.dateOfBirth),
    organisationType: row.corporate?.organisationType.key ?? null,
    organisationTypeLabel: row.corporate?.organisationType.label ?? null,
    cinFrn: row.corporate?.cinFrn ?? null,
    incorporationDate: isoDate(row.corporate?.incorporationDate),
    gstin: row.corporate?.gstin ?? null,
    active: row.active,
    directors: [...row.directors]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((d) => ({
        id: d.id,
        name: d.name,
        designation: d.designation,
        mobile: d.mobile,
        email: d.email,
      })),
    lawKeys: row.laws.map((l) => l.law.key).sort(),
  };
}

const ERRORS = {
  unique: 'A client with this PAN already exists',
  reference: 'The branch, organisation type or law does not exist',
};

@Injectable()
export class PrismaClientsRepository extends ClientsRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: RecordAuditUseCase,
  ) {
    super();
  }

  async list(query: ClientQuery): Promise<ClientPage> {
    const where = {
      deletedAt: null,
      ...(query.active === null ? {} : { active: query.active }),
      ...(query.branchIds ? { branchId: { in: query.branchIds } } : {}),
      ...(query.clientType
        ? {
            clientType:
              query.clientType === 'individual' ? ('INDIVIDUAL' as const) : ('CORPORATE' as const),
          }
        : {}),
      ...(query.q
        ? {
            OR: [
              { name: { contains: query.q, mode: 'insensitive' as const } },
              { clientCode: { contains: query.q, mode: 'insensitive' as const } },
              { pan: { contains: query.q, mode: 'insensitive' as const } },
              { corporate: { gstin: { contains: query.q, mode: 'insensitive' as const } } },
            ],
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.client.client.count({ where }),
      this.prisma.client.client.findMany({
        where,
        select: CLIENT_SELECT,
        orderBy: [{ clientCode: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return {
      items: rows.map(toRecord),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async findById(id: string, branchIds: string[] | null): Promise<ClientRecord | null> {
    const row = await this.prisma.client.client.findFirst({
      where: { id, deletedAt: null, ...(branchIds ? { branchId: { in: branchIds } } : {}) },
      select: CLIENT_SELECT,
    });
    return row && toRecord(row);
  }

  peekNextCode(): Promise<string> {
    return this.prisma.tx((tx) => peekNextCode(tx, 'client'));
  }

  async referenceData(): Promise<ReferenceData> {
    const [types, laws] = await Promise.all([
      this.prisma.client.organisationType.findMany({
        where: { deletedAt: null },
        select: { key: true, label: true },
        orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
      }),
      this.prisma.client.complianceLaw.findMany({
        where: { deletedAt: null },
        select: { key: true, label: true },
        orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
      }),
    ]);
    return {
      organisationTypes: types,
      laws,
    };
  }

  async create(
    input: ClientWrite,
    branchId: string,
    audit: ClientAuditSpec,
  ): Promise<ClientRecord> {
    try {
      return await this.prisma.tx(async (tx) => {
        const organisationTypeId = await this.organisationTypeIdFor(tx, input);
        const lawIds = await this.lawIds(tx, input.lawKeys);
        // The code is issued INSIDE this transaction: one atomic increment, never count + 1.
        const clientCode = await issueCode(tx, 'client');
        const created = await tx.client.create({
          data: {
            branchId,
            clientCode,
            ...this.fields(input),
            clientType: input.clientType === 'individual' ? 'INDIVIDUAL' : 'CORPORATE',
            createdBy: audit.userId,
            updatedBy: audit.userId,
          } as never,
          select: { id: true },
        });
        await this.writeDetails(tx, created.id, input, organisationTypeId, audit.userId, true);
        await this.writeChildren(tx, created.id, input, lawIds, audit.userId);
        await this.audit.executeIn(tx, {
          ...audit,
          entity: 'client',
          entityId: created.id,
          branchId,
          changes: { clientCode, ...audit.changes },
        });
        const row = await tx.client.findFirstOrThrow({
          where: { id: created.id },
          select: CLIENT_SELECT,
        });
        return toRecord(row);
      });
    } catch (error) {
      return this.rethrow(error);
    }
  }

  async update(id: string, input: ClientWrite, audit: ClientAuditSpec): Promise<ClientRecord> {
    try {
      return await this.prisma.tx(async (tx) => {
        const organisationTypeId = await this.organisationTypeIdFor(tx, input);
        const lawIds = await this.lawIds(tx, input.lawKeys);
        // clientCode, branchId and clientType are never part of an update.
        await tx.client.updateMany({
          where: { id, deletedAt: null },
          data: { ...this.fields(input), updatedBy: audit.userId },
        });
        await this.writeDetails(tx, id, input, organisationTypeId, audit.userId, false);
        await tx.clientDirector.updateMany({
          where: { clientId: id, deletedAt: null },
          data: { deletedAt: new Date() },
        });
        await tx.clientLaw.deleteMany({ where: { clientId: id } });
        await this.writeChildren(tx, id, input, lawIds, audit.userId);
        await this.audit.executeIn(tx, { ...audit, entity: 'client', entityId: id });
        const row = await tx.client.findFirstOrThrow({ where: { id }, select: CLIENT_SELECT });
        return toRecord(row);
      });
    } catch (error) {
      return this.rethrow(error);
    }
  }

  async setActive(id: string, active: boolean, audit: ClientAuditSpec): Promise<void> {
    await this.prisma.tx(async (tx) => {
      await tx.client.updateMany({
        where: { id, deletedAt: null },
        data: { active, updatedBy: audit.userId },
      });
      await this.audit.executeIn(tx, { ...audit, entity: 'client', entityId: id });
    });
  }

  async branchOf(id: string): Promise<string | null> {
    const row = await this.prisma.client.client.findFirst({
      where: { id, deletedAt: null },
      select: { branchId: true },
    });
    return row?.branchId ?? null;
  }

  async countTouchedBy(userId: string): Promise<number> {
    return this.prisma.client.client.count({
      where: { OR: [{ createdBy: userId }, { updatedBy: userId }] },
    });
  }

  /** Shared master fields only; the type-specific ones go to their own table. */
  private fields(input: ClientWrite) {
    return {
      name: input.name,
      city: input.city,
      district: input.district,
      pinCode: input.pinCode,
      state: input.state,
      country: input.country,
      landmark: input.landmark,
      email: input.email,
      phone: input.phone,
      pan: input.pan,
    };
  }

  private async organisationTypeIdFor(
    tx: TenantTransaction,
    input: ClientWrite,
  ): Promise<string | null> {
    if (input.clientType !== 'corporate') return null;
    const row = await tx.organisationType.findFirst({
      where: { key: input.organisationType, deletedAt: null },
      select: { id: true },
    });
    if (!row) {
      throw new ValidationError(
        `Unknown organisation type "${input.organisationType}"`,
        'UNKNOWN_REFERENCE',
      );
    }
    return row.id;
  }

  /** The individual or corporate detail row (one per client; the type never changes). */
  private async writeDetails(
    tx: TenantTransaction,
    clientId: string,
    input: ClientWrite,
    organisationTypeId: string | null,
    actorId: string,
    creating: boolean,
  ): Promise<void> {
    if (input.clientType === 'individual') {
      const data = { dateOfBirth: toDate(input.dateOfBirth), updatedBy: actorId };
      if (creating) {
        await tx.individualClient.create({
          data: { clientId, ...data, createdBy: actorId } as never,
        });
      } else {
        await tx.individualClient.updateMany({ where: { clientId }, data });
      }
      return;
    }
    const data = {
      cinFrn: input.cinFrn,
      incorporationDate: toDate(input.incorporationDate),
      gstin: input.gstin,
      organisationTypeId,
      updatedBy: actorId,
    };
    if (creating) {
      await tx.corporateClient.create({ data: { clientId, ...data, createdBy: actorId } as never });
    } else {
      await tx.corporateClient.updateMany({ where: { clientId }, data: data as never });
    }
  }

  private async lawIds(tx: TenantTransaction, keys: string[]): Promise<string[]> {
    if (!keys.length) return [];
    const rows = await tx.complianceLaw.findMany({
      where: { key: { in: keys }, deletedAt: null },
      select: { id: true, key: true },
    });
    const missing = keys.filter((k) => !rows.some((r) => r.key === k));
    if (missing.length) {
      throw new ValidationError(`Unknown law: ${missing.join(', ')}`, 'UNKNOWN_REFERENCE');
    }
    return rows.map((r) => r.id);
  }

  private async writeChildren(
    tx: TenantTransaction,
    clientId: string,
    input: ClientWrite,
    lawIds: string[],
    actorId: string,
  ): Promise<void> {
    if (input.clientType === 'corporate' && input.directors.length) {
      await tx.clientDirector.createMany({
        data: input.directors.map((d, index) => ({
          clientId,
          name: d.name,
          designation: d.designation,
          mobile: d.mobile,
          email: d.email,
          sortOrder: index,
          createdBy: actorId,
        })) as never,
      });
    }
    if (lawIds.length) {
      await tx.clientLaw.createMany({
        data: lawIds.map((lawId) => ({ clientId, lawId, createdBy: actorId })) as never,
      });
    }
  }

  private rethrow(error: unknown): never {
    return mapIntegrityError(error, ERRORS);
  }
}
