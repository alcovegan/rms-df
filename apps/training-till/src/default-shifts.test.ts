import { expect, test } from 'vitest';

import { createDefaultShifts } from './default-shifts.ts';

/** In Moscow it is already the 24th. */
const LATE_EVENING_IN_UTC = new Date('2026-12-23T22:30:00Z');

test('one closed shift of yesterday by the clock of the till', () => {
  const [shift, ...others] = createDefaultShifts(LATE_EVENING_IN_UTC);

  expect(others).toEqual([]);
  expect(shift).toMatchObject({ accountingDay: '2026-12-23' });
  expect(shift?.openedAt).toMatch(/^2026-12-23T/);
  expect(shift?.closedAt).toMatch(/^2026-12-23T/);
});

test('twelve receipts, two of them without a number', () => {
  const [shift] = createDefaultShifts(LATE_EVENING_IN_UTC);

  expect(shift?.receipts).toHaveLength(12);
  expect(shift?.receipts.filter(({ number }) => number === null)).toHaveLength(2);
});

test('only the date differs from day to day', () => {
  const [one] = createDefaultShifts(LATE_EVENING_IN_UTC);
  const [other] = createDefaultShifts(new Date('2027-03-01T12:00:00Z'));

  expect(other?.receipts).toEqual(one?.receipts);
});
