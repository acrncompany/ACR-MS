import { describe, expect, it } from 'vitest';
import { describeDatabaseUrl, isLocalHost, parseDatabaseUrl } from './database-url.js';

describe('database url', () => {
  it('never shows the password', () => {
    const url = 'postgresql://acrms_app:s3cret@127.0.0.1:5433/acrms?schema=public';
    expect(describeDatabaseUrl(url)).toBe('acrms_app@127.0.0.1:5433/acrms');
    expect(describeDatabaseUrl(url)).not.toContain('s3cret');
  });

  it('defaults the port and decodes names', () => {
    expect(parseDatabaseUrl('postgresql://u:p@db/acrms_test')).toEqual({
      host: 'db',
      port: '5432',
      database: 'acrms_test',
      user: 'u',
    });
  });

  it('knows the local hosts', () => {
    expect(isLocalHost('localhost')).toBe(true);
    expect(isLocalHost('127.0.0.1')).toBe(true);
    expect(isLocalHost('::1')).toBe(true);
    expect(isLocalHost('postgres')).toBe(false);
  });
});
