import { expect, test } from 'vitest';

import type { ExactNumber } from './ask-shifts.ts';
import { countReceipts, formatDay, formatMoment, formatMoney } from './format.ts';

/** Spaces inside a sum are of kinds that nobody can tell apart. */
const plain = (text: string) => text.replaceAll(/\s/g, ' ');
/** Without a zone it is the local time of the machine, as on the page. */
const NOW = new Date('2026-12-24T15:00:00');

test.each<[ExactNumber, string]>([
  ['84500.00', '84 500 ₽'],
  ['1500.5', '1 500,50 ₽'],
  ['10000.01', '10 000,01 ₽'],
  ['0', '0 ₽'],
  ['-120.5', '-120,50 ₽'],
  // Rounded only here, exactly half goes away from zero.
  ['0.005', '0,01 ₽'],
  // A number of JavaScript would show 12 345 678 901 234 568.
  ['12345678901234567.89', '12 345 678 901 234 567,89 ₽'],
])('%s roubles are shown as %s', (total, shown) => {
  expect(plain(formatMoney(total))).toBe(shown);
});

test.each([
  ['2026-12-22', '22 декабря, вторник'],
  ['2025-12-31', '31 декабря 2025, среда'],
])('the day %s is shown as %s in any time zone', (day, shown) => {
  expect(plain(formatDay(day, NOW))).toBe(shown);
});

test.each([
  ['today only the time', '2026-12-24T09:05:00', '09:05'],
  ['on another day also the date', '2026-12-23T23:10:00', '23 декабря, 23:10'],
])('%s', (_what, moment, shown) => {
  expect(plain(formatMoment(new Date(moment).toISOString(), NOW))).toBe(shown);
});

test.each([
  [0, '0 чеков'],
  [1, '1 чек'],
  [3, '3 чека'],
  [11, '11 чеков'],
  [112, '112 чеков'],
  [12_345, '12 345 чеков'],
])('%d receipts', (count, shown) => {
  expect(plain(countReceipts(count))).toBe(shown);
});
