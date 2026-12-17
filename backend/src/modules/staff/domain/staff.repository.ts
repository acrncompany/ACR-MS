import type { TenantTransaction } from '../../../core/database/prisma.service.js';
import {
  NewStaff,
  StaffAuditSpec,
  StaffChanges,
  StaffPage,
  StaffQuery,
  StaffRecord,
} from './staff.records.js';

export abstract class StaffRepository {
  abstract list(query: StaffQuery): Promise<StaffPage>;
  abstract findById(id: string): Promise<StaffRecord | null>;
  /** The user and everyone who reports to them, directly or indirectly. */
  abstract subtreeIds(userId: string): Promise<string[]>;
  /** The user's managers, directly or indirectly (the people above them). */
  abstract managerChainIds(userId: string): Promise<string[]>;
  abstract countReports(userId: string): Promise<number>;
  /** The ACTIVE, non-deleted login linked to that People employee, if any. */
  abstract findActiveIdByEmployee(employeeId: string): Promise<string | null>;
  /** Inserts user, role and branch access with the audit row. 409 on a taken username/link. */
  abstract create(input: NewStaff, audit: StaffAuditSpec): Promise<StaffRecord>;
  abstract update(id: string, changes: StaffChanges, audit: StaffAuditSpec): Promise<StaffRecord>;
  /** Status change + audit row + `inTransaction` (the session revoke) in ONE transaction. */
  abstract setStatus(
    id: string,
    status: 'ACTIVE' | 'DISABLED',
    audit: StaffAuditSpec,
    inTransaction?: (tx: TenantTransaction) => Promise<unknown>,
  ): Promise<void>;
  /** Changes the username (409 when taken) with the audit row. */
  abstract setUsername(id: string, username: string, audit: StaffAuditSpec): Promise<StaffRecord>;
  /**
   * Stores a new password hash (forcing a change at next login) with the audit row, and runs
   * `inTransaction` (e.g. the session revoke) in the SAME transaction: any failure rolls back all.
   */
  abstract setPassword(
    id: string,
    passwordHash: string,
    audit: StaffAuditSpec,
    inTransaction?: (tx: TenantTransaction) => Promise<unknown>,
  ): Promise<void>;
  /**
   * Soft delete: the row stays (audit references stay valid); username and email are released.
   * The audit row and `inTransaction` (the session revoke) run in the SAME transaction.
   */
  abstract softDelete(
    id: string,
    audit: StaffAuditSpec,
    inTransaction?: (tx: TenantTransaction) => Promise<unknown>,
  ): Promise<void>;
}
