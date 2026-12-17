import { Observable } from 'rxjs';
import { Page, PageQuery } from '../../../core/http/page';
import {
  AssignableStaff,
  LinkablePeople,
  NewStaffInput,
  StaffInput,
  StaffMember,
} from './admin.models';

export interface StaffQuery extends PageQuery {
  /** null = both active and inactive. */
  active: boolean | null;
}

export interface CreatedStaff {
  user: StaffMember;
  /** Present only when the server generated a temporary password. Shown ONCE; never stored. */
  temporaryPassword: string | null;
}

/**
 * Staff (users). Search and paging happen on the server. The server enforces visibility (own
 * subtree, or everyone for Board/GM), who may manage whom, and the delete-only-without-history
 * rule: a delete answers 409 with a message when the person has history.
 */
export abstract class StaffRepository {
  abstract list(query: StaffQuery): Observable<Page<StaffMember>>;
  abstract get(id: string): Observable<StaffMember>;
  /** Active people the caller may pick (manager dropdown). Deactivated people never appear. */
  abstract assignable(): Observable<AssignableStaff[]>;
  /** Positions the caller may create people in. */
  abstract creatablePositionIds(): Observable<string[]>;
  /**
   * Active People employees, CA and CMA articles a new login can be linked to. Null without
   * `hr.view` (then the login is created without a person).
   */
  abstract linkablePeople(): Observable<LinkablePeople | null>;
  abstract create(input: NewStaffInput): Observable<CreatedStaff>;
  abstract update(id: string, input: Partial<StaffInput>): Observable<StaffMember>;
  /** Changes someone's sign-in name (audited; never your own). */
  abstract changeUsername(id: string, username: string): Observable<StaffMember>;
  /** Password Manager: the people the caller may reset (not themselves, not anyone above). */
  abstract resettable(query: StaffQuery): Observable<Page<StaffMember>>;
  abstract setActive(id: string, active: boolean): Observable<void>;
  abstract delete(id: string): Observable<void>;
  /**
   * Admin issues a new temporary password (re-entering their OWN password). The server generates
   * it, returns it ONCE, ends the person's sessions and forces a change at next sign-in.
   */
  abstract resetPassword(
    id: string,
    currentPassword: string,
  ): Observable<{ temporaryPassword: string }>;
}
