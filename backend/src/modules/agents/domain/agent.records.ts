export interface AgentRecord {
  id: string;
  /** AGT-0001... Permanent, issued once, never reused. */
  code: string;
  name: string;
  address: string;
  phone: string;
  email: string | null;
}

/** What the user types. The server adds the code. */
export interface AgentInput {
  name: string;
  address: string;
  phone: string;
  email: string | null;
}

export interface AgentQuery {
  q: string | null;
  page: number;
  pageSize: number;
}

export interface AgentPage {
  items: AgentRecord[];
  total: number;
  page: number;
  pageSize: number;
}

/** A row of the work sheet's Reference dropdown. */
export interface AgentOption {
  id: string;
  code: string;
  name: string;
}

export interface AgentAuditSpec {
  action: string;
  userId: string;
  changes: Record<string, unknown>;
}
