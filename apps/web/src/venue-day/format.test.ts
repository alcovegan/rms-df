import { expect, test } from 'vitest';

import { formatSaleTime } from './format.ts';

/** By the clock of whoever runs the test. */
const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 15).toISOString();

test('a sale has its time, and one from after midnight its day too', () => {
  expect(formatSaleTime(at(25, 19), '2026-12-25')).toBe('19:15');
  expect(formatSaleTime(at(26, 0), '2026-12-25').replaceAll(/\s/g, ' ')).toBe('26 декабря, 00:15');
});
