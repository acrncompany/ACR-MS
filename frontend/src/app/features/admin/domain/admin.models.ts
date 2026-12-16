export type {
  Action,
  ExtraAction,
  ModuleDef,
  ModuleExtraActionDef,
  StandardAction,
  WorksheetAction,
  WorksheetActionDef,
} from './permission-matrix';
export { ACTIONS, MODULES, MODULE_EXTRA_ACTIONS, WORKSHEET_ACTIONS } from './permission-matrix';

/**
 * A department is a grouping label. `code` (OPS, FIN) is its permanent code, unique per tenant,
 * letters and "_" / "-" only (no level numbers). The reporting lines live on positions.
 */
export interface Department {
  id: string;
  name: string;
  code: string;
  parentId: string | null;
}

/** A position sits in a department, reports to another position and carries a role. */
export interface Position {
  id: string;
  title: string;
  departmentId: string;
  /** The reporting line: the position this one reports to. */
  parentId: string | null;
  roleId: string | null;
  /** Permanent code of the ROLE (e.g. FIN_OFFICER), unique per tenant, no level numbers. */
  code: string;
  /**
   * The CEO's short label (TM, TL, TD, AD, GM, P1). DISPLAY ONLY: the hierarchy comes from
   * `parentId` (position) and `managerId` (person), never from this code. Null until confirmed.
   */
  designationCode: string | null;
  /** Sees every record (Board, GM). Set by the system, not editable here. */
  seesAll: boolean;
}

/** A role is a set of permission keys ("clients.view"). Role editing is on the backlog. */
export interface Role {
  id: string;
  key: string;
  name: string;
  description: string | null;
  permissions: string[];
}

/** A staff member as the API returns them. The server decides who may see and manage whom. */
export interface StaffMember {
  id: string;
  /** The sign-in name (lower case), unique per firm. Changed only through `changeUsername`. */
  username: string;
  /** The linked People employee (optional) and its permanent code (ACR-0002). */
  employeeId: string | null;
  employeeCode: string | null;
  name: string;
  /** Contact only; never used to sign in. */
  email: string | null;
  phone: string | null;
  address: string | null;
  /** ISO date (YYYY-MM-DD). */
  dateOfBirth: string | null;
  dateOfJoining: string | null;
  positionId: string | null;
  positionName: string | null;
  positionCode: string | null;
  designationCode: string | null;
  departmentId: string | null;
  departmentName: string | null;
  roleName: string | null;
  managerId: string | null;
  managerName: string | null;
  managerUsername: string | null;
  /** Board/GM positions. */
  seesAll: boolean;
  /** The existing active/inactive flag (no second status field). */
  active: boolean;
  mustChangePassword: boolean;
  /** Whether the signed-in user may edit, deactivate or delete this person (decided by the server). */
  canManage?: boolean;
}

/** What the create/edit form sends. The username changes through its own endpoint. */
export interface StaffInput {
  name: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  dateOfBirth: string | null;
  dateOfJoining: string | null;
  positionId: string;
  managerId: string | null;
}

export interface NewStaffInput extends StaffInput {
  /** Optional with an employee link (default: that employee's code in lower case). */
  username?: string | null;
  /** The People employee this login belongs to (optional; one login per employee). */
  employeeId?: string | null;
  /** An admin-chosen password, or generate a temporary one (shown once). */
  password?: string;
  generateTemporaryPassword?: boolean;
}

/** An active person for assignment and manager dropdowns. */
export interface AssignableStaff {
  id: string;
  name: string;
  username: string;
  employeeCode: string | null;
  positionId: string | null;
  positionName: string | null;
}

/** An active People employee a new login may be linked to. */
export interface LinkableEmployee {
  id: string;
  name: string;
  /** ACR-0002: the default username, in lower case. */
  code: string;
}
