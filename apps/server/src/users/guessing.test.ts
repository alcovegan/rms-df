import { expect, test } from 'vitest';

import { type Failures, judgeAttempt } from './guessing.ts';

const START = Date.parse('2027-01-01T10:00:00Z');
const at = (minutes: number) => new Date(START + minutes * 60_000);

/** Fails again and again, each time as soon as it is allowed. Returns the minutes of every wait. */
function fail(times: number): { readonly waits: number[]; readonly last: Failures | undefined; readonly now: Date } {
  const waits: number[] = [];
  let last: Failures | undefined;
  let now = at(0);
  for (let count = 0; count < times; count += 1) {
    const attempt = judgeAttempt(last, now);
    if (!attempt.isAllowed) throw new Error('The wait should be over');
    last = attempt.failures;
    waits.push(last.waitUntil ? (last.waitUntil.getTime() - now.getTime()) / 60_000 : 0);
    now = last.waitUntil ?? now;
  }
  return { waits, last, now };
}

test('five mistakes cost one minute, and every further one twice as much, up to a quarter of an hour', () => {
  expect(fail(11).waits).toEqual([0, 0, 0, 0, 1, 2, 4, 8, 15, 15, 15]);
});

test('until the wait is over, no attempt is allowed and the rest of it is told in whole seconds', () => {
  const { last } = fail(5);
  expect(judgeAttempt(last, at(0))).toEqual({ isAllowed: false, retryAfterSeconds: 60 });
  expect(judgeAttempt(last, new Date(START + 59_001))).toEqual({ isAllowed: false, retryAfterSeconds: 1 });
  expect(judgeAttempt(last, at(1)).isAllowed).toBe(true);
});

test('a day without a mistake forgets the earlier ones', () => {
  const { last } = fail(9);
  const failedAt = last?.lastAt.getTime() ?? 0;
  expect(judgeAttempt(last, new Date(failedAt + 86_399_999))).toMatchObject({ failures: { failures: 10 } });
  expect(judgeAttempt(last, new Date(failedAt + 86_400_000))).toMatchObject({ failures: { failures: 1, waitUntil: null } });
});

test('after years of guessing the wait is still a quarter of an hour', () => {
  const attempt = judgeAttempt({ failures: 2_000_000, lastAt: at(0), waitUntil: null }, at(1));
  expect(attempt).toMatchObject({ failures: { waitUntil: at(16) } });
});
