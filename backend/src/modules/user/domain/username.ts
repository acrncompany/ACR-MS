/**
 * Usernames (the sign-in name; email is never used to sign in). Stored trimmed and lower case,
 * so they match case-insensitively; unique per tenant among non-deleted users (CHECK + partial
 * unique index on users). Default = the linked employee's People code in lower case (acr-0002).
 */
export const USERNAME_PATTERN = /^[a-z0-9._@-]{3,64}$/;

/** The shape of a People code in lower case (prefix of 1-10 letters/digits, "-", 4+ digits). */
const CODE_LIKE = /^[a-z0-9]{1,10}-[0-9]{4,}$/;

export function normalizeUsername(value: string): string {
  return value.trim().toLowerCase();
}

/**
 * Problems with a username, as readable sentences (empty = valid; uniqueness not checked). A
 * name shaped like a People code is refused unless it IS the linked employee's own code, so a
 * later default can never collide with someone's chosen name.
 */
export function usernameProblems(username: string, linkedEmployeeCode: string | null): string[] {
  const problems: string[] = [];
  if (!USERNAME_PATTERN.test(username)) {
    problems.push('use 3 to 64 characters: letters, digits, dot, underscore, hyphen or @');
  }
  if (CODE_LIKE.test(username) && username !== linkedEmployeeCode?.toLowerCase()) {
    problems.push('a name shaped like an employee code is only allowed for that employee');
  }
  return problems;
}
