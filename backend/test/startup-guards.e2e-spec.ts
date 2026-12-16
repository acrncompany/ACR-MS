import { cpSync, mkdtempSync, rmSync, mkdirSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { AppConfig } from '../src/core/config/app-config.js';
import { BasePrismaClient } from '../src/core/database/base-prisma-client.js';
import { assertTestDatabase } from './support/test-db-guard.js';

/** Startup refuses a database whose migrations differ from the build; e2e refuses non-test DBs. */
describe('startup migration check', () => {
  const dirs: string[] = [];
  afterAll(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

  function client(migrationsDir: string): BasePrismaClient {
    const config = {
      get: (key: string) =>
        key === 'MIGRATIONS_DIR' ? migrationsDir : (process.env.DATABASE_URL as string),
    } as unknown as AppConfig;
    return new BasePrismaClient(config);
  }

  function copyOfMigrations(): string {
    const dir = mkdtempSync(join(tmpdir(), 'acrms-migrations-'));
    dirs.push(dir);
    cpSync('prisma/migrations', dir, { recursive: true });
    return dir;
  }

  it('starts when the database matches the shipped migrations', async () => {
    const db = client('prisma/migrations');
    try {
      await expect(db.onModuleInit()).resolves.toBeUndefined();
    } finally {
      await db.$disconnect();
    }
  });

  it('refuses to start with a pending migration', async () => {
    const dir = copyOfMigrations();
    mkdirSync(join(dir, '99991231000000_not_applied'));
    const db = client(dir);
    try {
      await expect(db.onModuleInit()).rejects.toThrow(/Pending migration\(s\): 99991231000000/);
    } finally {
      await db.$disconnect();
    }
  });

  it('refuses to start when the database is newer than the code', async () => {
    const dir = copyOfMigrations();
    const last = readdirSync(dir)
      .filter((name) => /^\d/.test(name))
      .sort()
      .at(-1)!;
    rmSync(join(dir, last), { recursive: true });
    const db = client(dir);
    try {
      await expect(db.onModuleInit()).rejects.toThrow(/NEWER than the code/);
    } finally {
      await db.$disconnect();
    }
  });
});

describe('e2e database guard', () => {
  const local = (db: string) => `postgresql://u:p@127.0.0.1:5433/${db}`;

  it('accepts a local *_test database', () => {
    expect(() =>
      assertTestDatabase({
        DATABASE_URL: local('acrms_test'),
        MIGRATION_DATABASE_URL: local('acrms_test'),
      }),
    ).not.toThrow();
  });

  it('refuses the dev database', () => {
    expect(() =>
      assertTestDatabase({
        DATABASE_URL: local('acrms'),
        MIGRATION_DATABASE_URL: local('acrms_test'),
      }),
    ).toThrow(/ends with _test/);
  });

  it('refuses a remote host and the VPS target', () => {
    expect(() =>
      assertTestDatabase({
        DATABASE_URL: 'postgresql://u:p@db.example.com:5432/acrms_test',
        MIGRATION_DATABASE_URL: local('acrms_test'),
      }),
    ).toThrow(/not localhost/);
    expect(() =>
      assertTestDatabase({
        DB_TARGET: 'vps',
        DATABASE_URL: local('acrms_test'),
        MIGRATION_DATABASE_URL: local('acrms_test'),
      }),
    ).toThrow(/DB_TARGET=vps/);
  });

  it('runs this suite against acrms_test', () => {
    expect(process.env.DATABASE_URL).toMatch(/\/acrms_test\?/);
  });
});
