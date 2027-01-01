const MINUTE_MS = 60_000;
/** So many mistakes in a row cost nothing. */
const FREE_FAILURES = 5;
const FIRST_WAIT_MS = MINUTE_MS;
const LONGEST_WAIT_MS = 15 * MINUTE_MS;
const FORGOTTEN_AFTER_MS = 24 * 60 * MINUTE_MS;
const SECOND_MS = 1_000;

/** What is remembered of the attempts with one phone number, whether somebody has it or not. */
export interface Failures {
  /** In a row. */
  readonly failures: number;
  readonly lastAt: Date;
  readonly waitUntil: Date | null;
}

export type Attempt =
  | { readonly isAllowed: false; readonly retryAfterSeconds: number }
  /** `failures`: what is remembered if it fails. It is written down before the password is checked: many attempts at once count as well. */
  | { readonly isAllowed: true; readonly failures: Failures };

function waitAfter(failures: number): number {
  if (failures < FREE_FAILURES) return 0;
  return Math.min(FIRST_WAIT_MS * 2 ** (failures - FREE_FAILURES), LONGEST_WAIT_MS);
}

/** Whether a password may be tried now. */
export function judgeAttempt(before: Failures | undefined, now: Date): Attempt {
  const waitMs = (before?.waitUntil?.getTime() ?? 0) - now.getTime();
  if (waitMs > 0) return { isAllowed: false, retryAfterSeconds: Math.ceil(waitMs / SECOND_MS) };
  const isForgotten = !before || now.getTime() - before.lastAt.getTime() >= FORGOTTEN_AFTER_MS;
  const failures = (isForgotten ? 0 : before.failures) + 1;
  const wait = waitAfter(failures);
  return { isAllowed: true, failures: { failures, lastAt: now, waitUntil: wait === 0 ? null : new Date(now.getTime() + wait) } };
}
