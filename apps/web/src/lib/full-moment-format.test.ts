import { expect, test, vi } from 'vitest';

import { formatFullMoment } from './format.ts';

// Before the imports: a format of Intl keeps the time zone in which it was made.
vi.hoisted(() => vi.stubEnv('TZ', 'Europe/Moscow'));

test.each([
  ['the year is always there', '2026-12-30T11:05:00.000Z', '30 декабря 2026, 14:05'],
  ['the day and the year of the reader', '2026-12-31T21:30:00.000Z', '1 января 2027, 00:30'],
])('%s', (_what, iso, words) => {
  expect(formatFullMoment(iso).replaceAll(/\s/g, ' ')).toBe(words);
});
