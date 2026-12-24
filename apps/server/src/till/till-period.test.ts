import { expect, test } from 'vitest';

import { firstMomentToAskAbout } from './till-period.ts';

const NOW = Date.parse('2026-12-24T12:00:00.000Z');

test.each([
  ['the usual poll: the last week', '2026-12-24T11:55:00.000Z', '2026-12-17T11:55:00.000Z'],
  ['after an absence: a week more than it lasted', '2026-12-03T08:00:00.000Z', '2026-11-26T08:00:00.000Z'],
  ['the very first poll: eight weeks', undefined, '2026-10-29T12:00:00.000Z'],
  // The clock of the database may be ahead.
  ['a success in the future', '2026-12-25T12:00:00.000Z', '2026-12-17T12:00:00.000Z'],
])('%s', (_what, lastSuccessAt, expected) => {
  expect(firstMomentToAskAbout(lastSuccessAt, NOW)).toBe(expected);
});
