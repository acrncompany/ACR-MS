export interface PlatformAuditEntry {
  id: string;
  at: string;
  action: string;
  actor: { id: string; name: string; username: string; email: string | null } | null;
  tenant: { id: string; name: string; firmCode: string } | null;
  targetType: string;
  targetId: string | null;
  reason: string | null;
  ip: string | null;
  before: unknown;
  after: unknown;
}

export interface PlatformAuditQuery {
  tenantId: string | null;
  actorId: string | null;
  action: string | null;
  page: number;
  pageSize: number;
}

export interface PlatformAuditResult {
  rows: PlatformAuditEntry[];
  total: number;
  page: number;
  pageSize: number;
}

export interface PlatformAuditFilters {
  actions: string[];
  admins: {
    id: string;
    name: string;
    username: string;
    email: string | null;
    isActive: boolean;
  }[];
}
