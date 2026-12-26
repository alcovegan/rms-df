import { expect, test } from 'vitest';

import { describeTerm } from './term.ts';

test.each([
  ['2026-01-01', null, 'с 1 января'],
  ['2026-02-01', '2026-11-30', 'с 1 февраля по 30 ноября включительно'],
  ['2025-12-31', '2027-01-01', 'с 31 декабря 2025 по 1 января 2027 включительно'],
])('from %s to %s', (validFrom, validTo, expected) => {
  expect(describeTerm({ validFrom, validTo }, '2026-12-25').replaceAll('\u00A0', ' ')).toBe(expected);
});
