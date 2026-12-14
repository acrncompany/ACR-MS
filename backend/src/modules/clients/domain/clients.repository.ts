import {
  ClientAuditSpec,
  ClientPage,
  ClientQuery,
  ClientRecord,
  ClientWrite,
  ReferenceData,
} from './client.records.js';

export abstract class ClientsRepository {
  abstract list(query: ClientQuery): Promise<ClientPage>;
  /** `branchIds` null = any branch. */
  abstract findById(id: string, branchIds: string[] | null): Promise<ClientRecord | null>;
  abstract referenceData(): Promise<ReferenceData>;
  /** Preview of the next client code. Reserves nothing; `create` issues the real one. */
  abstract peekNextCode(): Promise<string>;
  /**
   * Issues the client code and inserts the client, type details, directors and laws in ONE transaction
   * together with the audit row.
   */
  abstract create(
    input: ClientWrite,
    branchId: string,
    audit: ClientAuditSpec,
  ): Promise<ClientRecord>;
  /** Replaces the fields, type details, directors and laws in one transaction with the audit row. */
  abstract update(id: string, input: ClientWrite, audit: ClientAuditSpec): Promise<ClientRecord>;
  abstract setActive(id: string, active: boolean, audit: ClientAuditSpec): Promise<void>;
  /** Clients a person created or edited (part of the "has history" check). */
  abstract countTouchedBy(userId: string): Promise<number>;
  /** Branch of a non-deleted client; null when it does not exist. */
  abstract branchOf(id: string): Promise<string | null>;
}
