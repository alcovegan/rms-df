export const SHORTEST_PASSWORD = 8;
/** Enough for a whole sentence. Without an end somebody could send a book and let the server work on it. */
export const LONGEST_PASSWORD = 200;

export type PasswordProblem = 'too_short' | 'too_long';

/** What is wrong with a new password, or nothing. Its length is the only rule, and a space counts like every other character. */
export function findPasswordProblem(password: string): PasswordProblem | undefined {
  const { length } = Array.from(password);
  if (length < SHORTEST_PASSWORD) return 'too_short';
  return length > LONGEST_PASSWORD ? 'too_long' : undefined;
}
