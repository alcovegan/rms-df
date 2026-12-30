import { expect, test, vi } from 'vitest';

import { formatMoment } from './format.ts';

// Before the imports: a format of Intl keeps the time zone in which it was made.
vi.hoisted(() => vi.stubEnv('TZ', 'Europe/Moscow'));

/** 19:00 in Moscow. */
const NOW = new Date('2026-12-27T16:00:00.000Z');

test.each([
  ['today: the time alone', '2026-12-27T05:30:00.000Z', '08:30'],
  ['another day of this year', '2026-12-26T05:30:00.000Z', '26 декабря, 08:30'],
  ['the same day of another year must not look like today', '2025-12-27T05:30:00.000Z', '27 декабря 2025, 08:30'],
  ['the year of the reader: it is January there already', '2025-12-31T21:30:00.000Z', '1 января, 00:30'],
])('%s', (_what, iso, words) => {
  expect(formatMoment(iso, NOW).replaceAll(/\s/g, ' ')).toBe(words);
});
