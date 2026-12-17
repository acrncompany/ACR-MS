import { describe, expect, it } from 'vitest';
import {
  activePasswordPolicy,
  assertStrongPassword,
  describePasswordPolicy,
  passwordProblems,
  WeakPasswordError,
} from './password-policy.js';
import { generateTemporaryPassword } from './temporary-password.js';

// The mode is passed explicitly so the result never depends on the PASSWORD_POLICY of the shell.
describe('password policy (strict)', () => {
  const problems = (password: string, subject = {}) =>
    passwordProblems(password, subject, 'strict');

  it('accepts a strong password', () => {
    expect(problems('Tr0ub4dor&Cherry-Pickle')).toEqual([]);
  });

  it('rejects short, single-class and missing-class passwords', () => {
    expect(problems('Abc1!')).toContain('use at least 12 characters');
    expect(problems('alllowercaseletters')).toEqual(
      expect.arrayContaining(['add an upper-case letter', 'add a digit', 'add a symbol']),
    );
    expect(problems('NoSymbolsHere123')).toContain('add a symbol');
  });

  it('rejects common passwords, also when padded', () => {
    expect(problems('Password123!')).toContain('it is too common');
    expect(problems('Xx-Welcome123-Xx')).toContain('it is too common');
  });

  it('rejects a password containing the email or name', () => {
    expect(problems('Priya.nair#2026!', { email: 'priya.nair@acr.test' })).toContain(
      'it must not contain your email',
    );
    expect(problems('Meera-Pillai-2026!', { name: 'Meera Pillai' })).toContain(
      'it must not contain your name',
    );
  });

  it('refuses the seed default admin@123', () => {
    expect(() => assertStrongPassword('admin@123', {}, 'strict')).toThrow(WeakPasswordError);
  });

  it('generates temporary passwords that satisfy the policy', () => {
    for (let i = 0; i < 200; i++) {
      const password = generateTemporaryPassword();
      expect(password).toHaveLength(16);
      expect(problems(password)).toEqual([]);
    }
    expect(generateTemporaryPassword()).not.toBe(generateTemporaryPassword());
  });
});

describe('password policy (relaxed, testing only)', () => {
  const problems = (password: string, subject = {}) =>
    passwordProblems(password, subject, 'relaxed');

  it('accepts any password of 6 or more characters', () => {
    expect(problems('admin@123')).toEqual([]);
    expect(problems('abcdef')).toEqual([]);
    expect(problems('password')).toEqual([]);
    expect(problems('priya123', { email: 'priya@acr.test', name: 'Priya', username: 'priya' })).toEqual(
      [],
    );
  });

  it('still refuses fewer than 6 and more than 128 characters', () => {
    expect(problems('abc12')).toEqual(['use at least 6 characters']);
    expect(problems('a'.repeat(129))).toEqual(['use at most 128 characters']);
    expect(() => assertStrongPassword('12345', {}, 'relaxed')).toThrow(WeakPasswordError);
  });

  it('describes itself for the sign-in UIs', () => {
    expect(describePasswordPolicy('relaxed')).toMatchObject({ mode: 'relaxed', minLength: 6 });
    expect(describePasswordPolicy('strict')).toMatchObject({ mode: 'strict', minLength: 12 });
  });
});

describe('activePasswordPolicy', () => {
  it('is strict unless PASSWORD_POLICY is relaxed (fails safe)', () => {
    expect(activePasswordPolicy({})).toBe('strict');
    expect(activePasswordPolicy({ PASSWORD_POLICY: 'strict' })).toBe('strict');
    expect(activePasswordPolicy({ PASSWORD_POLICY: 'off' })).toBe('strict');
    expect(activePasswordPolicy({ PASSWORD_POLICY: 'relaxed' })).toBe('relaxed');
    expect(activePasswordPolicy({ PASSWORD_POLICY: ' Relaxed ' })).toBe('relaxed');
  });

  it('is what passwordProblems uses when no mode is given', () => {
    const previous = process.env.PASSWORD_POLICY;
    try {
      process.env.PASSWORD_POLICY = 'relaxed';
      expect(passwordProblems('admin@123')).toEqual([]);
      process.env.PASSWORD_POLICY = 'strict';
      expect(passwordProblems('admin@123')).not.toEqual([]);
    } finally {
      if (previous === undefined) delete process.env.PASSWORD_POLICY;
      else process.env.PASSWORD_POLICY = previous;
    }
  });
});
