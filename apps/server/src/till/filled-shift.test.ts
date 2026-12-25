import { decimal } from '@rms/domain';
import { expect, test } from 'vitest';

import { chooseChange } from './shift-change.ts';
import { completeWith } from './shift-content.ts';
import type { SaleLine, TillShift } from './till.ts';

const NOON = '2026-12-23T09:00:00.000Z';
const EVENING = '2026-12-23T17:00:00.000Z';
const HERE = '1b17ee6b-c499-4916-9347-fe854d3067b4';
const THERE = '7d2f1c55-90ab-4a57-8f0e-2b5f3f1d9e10';

const line = (receiptNumber: number | null, soldAt?: string | null): SaleLine => ({
  receiptNumber,
  dishCode: '0012',
  dishName: 'Борщ',
  quantity: decimal('1'),
  sum: decimal('450'),
  ...(soldAt !== undefined && { soldAt }),
});
const shift = (changes: Partial<TillShift> = {}): TillShift => ({
  tillShiftId: 'one',
  number: 17,
  accountingDay: '2026-12-23',
  openedAt: '2026-12-23T07:00:00.000Z',
  closedAt: '2026-12-23T20:00:00.000Z',
  pointOfSaleId: HERE,
  receiptCount: 2,
  saleLines: [line(1, NOON), line(null, EVENING)],
  declaredTotal: decimal('900'),
  ...changes,
});
const change = (stored: TillShift, loaded: TillShift, version = 1) => chooseChange({ version, content: stored }, loaded);

/** As ticket 03 has loaded it: neither moments nor a point of sale. */
const OLD = shift({ pointOfSaleId: null, saleLines: [line(1, null), line(null, null)] });

test('what the till had not told before is written into the version that is there, closed or not, the last one or the first', () => {
  expect(change(OLD, shift())).toBe('fill');
  expect(change(OLD, shift(), 3)).toBe('fill');
  expect(change({ ...OLD, closedAt: null }, shift({ closedAt: null }))).toBe('fill');
  expect(change({ ...OLD, pointOfSaleId: HERE }, shift()), 'only the moments').toBe('fill');
  expect(change(shift({ saleLines: [line(1, null), line(null, EVENING)] }), shift()), 'only one moment').toBe('fill');
});

test('something else that has changed at the same time is a correction like any other', () => {
  expect(change(OLD, shift({ receiptCount: 3 }))).toBe('add');
});

test.each<[string, Partial<TillShift>]>([
  ['another moment', { saleLines: [line(1, EVENING), line(null, EVENING)] }],
  ['another point of sale', { pointOfSaleId: THERE }],
])('%s is a correction', (_what, changes) => {
  expect(change(shift(), shift(changes))).toBe('add');
  expect(change(shift({ closedAt: null }), shift({ closedAt: null, ...changes }))).toBe('rewrite');
});

test('a till that says less than before has not changed anything', () => {
  expect(change(shift(), OLD)).toBe('none');
  expect(change(shift(), shift())).toBe('none');
});

test('filling in keeps what only RMS still knows', () => {
  const known = shift({ saleLines: [line(1, NOON), line(null, null)] });
  const loaded = shift({ pointOfSaleId: null, saleLines: [line(1, null), line(null, EVENING)] });

  expect(completeWith(loaded, known)).toMatchObject({ pointOfSaleId: HERE, saleLines: [{ soldAt: NOON }, { soldAt: EVENING }] });
});
