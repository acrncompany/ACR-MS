import { Injectable } from '@nestjs/common';
import { ForbiddenError, NotFoundError, ValidationError } from '../../../core/errors/app-error.js';
import type { Actor } from '../../access/domain/actor.js';
import { ListCredentialFieldsUseCase } from '../../credentials/domain/credentials.use-cases.js';
import {
  ClientDetail,
  ClientPage,
  ClientQuery,
  ClientRecord,
  ClientWrite,
  ReferenceData,
} from './client.records.js';
import { ClientsRepository } from './clients.repository.js';

/** Branch visibility: clients of the actor's branches; everything for an all-branches position. */
export function branchScope(actor: Actor): string[] | null {
  return actor.allBranches ? null : actor.branchIds;
}

/**
 * LIST: client master visibility is CURRENTLY "everyone with clients.view, within their
 * branches". To be reviewed for client confidentiality (restrict to the assigned team) later.
 */
@Injectable()
export class ListClientsUseCase {
  constructor(private readonly clients: ClientsRepository) {}

  execute(actor: Actor, query: Omit<ClientQuery, 'branchIds'>): Promise<ClientPage> {
    return this.clients.list({ ...query, branchIds: branchScope(actor) });
  }
}

@Injectable()
export class GetClientUseCase {
  constructor(
    private readonly clients: ClientsRepository,
    private readonly credentialFields: ListCredentialFieldsUseCase,
  ) {}

  /** The record WITHOUT credentials (also the visibility check for the credential endpoints). */
  async find(actor: Actor, id: string): Promise<ClientRecord> {
    const client = await this.clients.findById(id, branchScope(actor));
    if (!client) throw new NotFoundError('Client not found');
    return client;
  }

  async execute(actor: Actor, id: string): Promise<ClientDetail> {
    const client = await this.find(actor, id);
    const [credentialsSet, credentialValues] = await Promise.all([
      this.credentialFields.execute(id),
      this.credentialFields.values(id),
    ]);
    return { ...client, credentialsSet, credentialValues };
  }
}

@Injectable()
export class GetClientReferenceDataUseCase {
  constructor(private readonly clients: ClientsRepository) {}

  execute(): Promise<ReferenceData> {
    return this.clients.referenceData();
  }
}

/** The code the next client will most likely get; shown in the "new client" form only. */
@Injectable()
export class PeekClientCodeUseCase {
  constructor(private readonly clients: ClientsRepository) {}

  async execute(): Promise<{ code: string }> {
    return { code: await this.clients.peekNextCode() };
  }
}

@Injectable()
export class CreateClientUseCase {
  constructor(private readonly clients: ClientsRepository) {}

  async execute(actor: Actor, input: ClientWrite & { branchId?: string }): Promise<ClientRecord> {
    const { branchId: requested, ...write } = input;
    const branchId = requested ?? actor.homeBranchId;
    if (!branchId) {
      throw new ValidationError('Choose a branch for the client', 'BRANCH_REQUIRED');
    }
    if (!actor.allBranches && !actor.branchIds.includes(branchId)) {
      throw new ForbiddenError('You cannot create clients in this branch');
    }
    return this.clients.create(write, branchId, {
      action: 'client.create',
      userId: actor.userId,
      changes: summary(write),
    });
  }
}

@Injectable()
export class UpdateClientUseCase {
  constructor(private readonly clients: ClientsRepository) {}

  async execute(actor: Actor, id: string, input: ClientWrite): Promise<ClientRecord> {
    const current = await this.clients.findById(id, branchScope(actor));
    if (!current) throw new NotFoundError('Client not found');
    if (current.clientType !== input.clientType) {
      throw new ValidationError(
        'The client type cannot be changed after the client is created',
        'CLIENT_TYPE_LOCKED',
      );
    }
    const before = summary(toWrite(current));
    const after = summary(input);
    const changed = Object.keys(after).filter(
      (k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]),
    );
    return this.clients.update(id, input, {
      action: 'client.update',
      userId: actor.userId,
      changes: {
        fields: changed,
        before: pick(before, changed),
        after: pick(after, changed),
      },
    });
  }
}

/** Deactivate or reactivate. There is no delete: a client keeps its history and its code. */
@Injectable()
export class SetClientActiveUseCase {
  constructor(private readonly clients: ClientsRepository) {}

  async execute(actor: Actor, id: string, active: boolean): Promise<void> {
    const current = await this.clients.findById(id, branchScope(actor));
    if (!current) throw new NotFoundError('Client not found');
    if (current.active === active) return;
    await this.clients.setActive(id, active, {
      action: active ? 'client.reactivate' : 'client.deactivate',
      userId: actor.userId,
      changes: { clientCode: current.clientCode },
    });
  }
}

/** Part of the "has history" check before a person may be deleted. */
/** The branch a client belongs to (work sheets take it over); null for an unknown client. */
@Injectable()
export class FindClientBranchUseCase {
  constructor(private readonly clients: ClientsRepository) {}

  execute(clientId: string): Promise<string | null> {
    return this.clients.branchOf(clientId);
  }
}

@Injectable()
export class CountUserClientFootprintUseCase {
  constructor(private readonly clients: ClientsRepository) {}

  execute(userId: string): Promise<number> {
    return this.clients.countTouchedBy(userId);
  }
}

function toWrite(c: ClientRecord): ClientWrite {
  const base = {
    name: c.name,
    city: c.city,
    district: c.district,
    pinCode: c.pinCode,
    state: c.state,
    country: c.country,
    landmark: c.landmark,
    email: c.email,
    phone: c.phone,
    pan: c.pan,
    lawKeys: c.lawKeys,
  };
  if (c.clientType === 'individual') {
    return { ...base, clientType: 'individual', dateOfBirth: c.dateOfBirth };
  }
  return {
    ...base,
    clientType: 'corporate',
    organisationType: c.organisationType ?? '',
    cinFrn: c.cinFrn,
    incorporationDate: c.incorporationDate,
    gstin: c.gstin,
    directors: c.directors.map((d) => ({
      name: d.name,
      designation: d.designation,
      mobile: d.mobile,
      email: d.email,
    })),
  };
}

/** Everything about a client is non-secret (credentials live in their own table and audit). */
function summary(w: ClientWrite): Record<string, unknown> {
  const base = {
    clientType: w.clientType,
    name: w.name,
    city: w.city,
    district: w.district,
    pinCode: w.pinCode,
    state: w.state,
    country: w.country,
    landmark: w.landmark,
    email: w.email,
    phone: w.phone,
    pan: w.pan,
    lawKeys: [...w.lawKeys].sort(),
  };
  if (w.clientType === 'individual') return { ...base, dateOfBirth: w.dateOfBirth };
  return {
    ...base,
    organisationType: w.organisationType,
    cinFrn: w.cinFrn,
    incorporationDate: w.incorporationDate,
    gstin: w.gstin,
    directors: w.directors.map((d) => ({ name: d.name, designation: d.designation })),
  };
}

function pick(source: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  return Object.fromEntries(keys.map((k) => [k, source[k]]));
}
