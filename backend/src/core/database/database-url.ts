/** The parts of a PostgreSQL URL that are safe to print: never the password. */
export interface DatabaseTarget {
  host: string;
  port: string;
  database: string;
  user: string;
}

export function parseDatabaseUrl(url: string): DatabaseTarget {
  const parsed = new URL(url);
  return {
    host: parsed.hostname.replace(/^\[|\]$/g, ''),
    port: parsed.port || '5432',
    database: decodeURIComponent(parsed.pathname.replace(/^\//, '')),
    user: decodeURIComponent(parsed.username),
  };
}

/** "acrms_app@127.0.0.1:5433/acrms" (no password). */
export function describeDatabaseUrl(url: string): string {
  const t = parseDatabaseUrl(url);
  return `${t.user}@${t.host}:${t.port}/${t.database}`;
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

export function isLocalHost(host: string): boolean {
  return LOCAL_HOSTS.has(host.toLowerCase());
}
