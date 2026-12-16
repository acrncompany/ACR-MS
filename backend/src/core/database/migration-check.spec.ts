import { describe, expect, it } from 'vitest';
import { compareMigrations, migrationProblem } from './migration-check.js';

const row = (migration_name: string, finished = true, rolled_back = false) => ({
  migration_name,
  finished,
  rolled_back,
});

describe('startup migration check', () => {
  it('accepts a database with exactly the shipped migrations', () => {
    const result = compareMigrations(['001_a', '002_b'], [row('001_a'), row('002_b')]);
    expect(result).toEqual({ pending: [], unknown: [], failed: [] });
    expect(migrationProblem(result)).toBeNull();
  });

  it('reports pending migrations', () => {
    const result = compareMigrations(['001_a', '002_b'], [row('001_a')]);
    expect(result.pending).toEqual(['002_b']);
    expect(migrationProblem(result)).toMatch(/Pending migration\(s\): 002_b/);
  });

  it('reports a database that is newer than the code', () => {
    const result = compareMigrations(['001_a'], [row('001_a'), row('002_b')]);
    expect(result.unknown).toEqual(['002_b']);
    expect(migrationProblem(result)).toMatch(/NEWER than the code/);
  });

  it('reports a failed migration and treats it as not applied', () => {
    const result = compareMigrations(['001_a', '002_b'], [row('001_a'), row('002_b', false)]);
    expect(result.failed).toEqual(['002_b']);
    expect(result.pending).toEqual(['002_b']);
    expect(migrationProblem(result)).toMatch(/Failed migration/);
  });

  it('ignores a rolled-back attempt that was applied again', () => {
    const result = compareMigrations(['001_a'], [row('001_a', false, true), row('001_a')]);
    expect(migrationProblem(result)).toBeNull();
  });

  it('reports every migration as pending on an empty database', () => {
    expect(compareMigrations(['001_a'], []).pending).toEqual(['001_a']);
  });
});
