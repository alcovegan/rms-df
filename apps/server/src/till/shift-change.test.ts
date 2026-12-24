import { decimal } from '@rms/domain';
import { expect, test } from 'vitest';

import { chooseChange, type StoredVersion } from './shift-change.ts';
import type { SaleLine, TillShift } from './till.ts';

const LINE: SaleLine = { receiptNumber: 1, dishCode: '0012', dishName: 'Борщ', quantity: decimal('1'), sum: decimal('450') };
const OPEN: TillShift = {
  tillShiftId: 'one',
  number: 17,
  accountingDay: '2026-12-23',
  openedAt: '2026-12-23T07:00:00.000Z',
  closedAt: null,
  receiptCount: 1,
  saleLines: [LINE],
  declaredTotal: decimal('450'),
};
const GROWN: TillShift = { ...OPEN, receiptCount: 2, saleLines: [LINE, { ...LINE, receiptNumber: 2 }], declaredTotal: decimal('900') };
const CLOSED: TillShift = { ...OPEN, closedAt: '2026-12-23T20:00:00.000Z' };
const EMPTY: TillShift = { ...CLOSED, accountingDay: null, receiptCount: 0, saleLines: [], declaredTotal: decimal('0') };

const stored = (content: TillShift, version = 1): StoredVersion => ({ version, content });

test('a shift that RMS does not know yet', () => {
  expect(chooseChange(undefined, OPEN)).toBe('add');
});

test('the same shift again', () => {
  expect(chooseChange(stored(CLOSED), CLOSED)).toBe('none');
});

test('new sales in an open shift are no correction', () => {
  expect(chooseChange(stored(OPEN), GROWN)).toBe('rewrite');
});

test('closing is a part of the usual life of a shift', () => {
  expect(chooseChange(stored(OPEN), { ...GROWN, closedAt: CLOSED.closedAt })).toBe('rewrite');
});

test('everything after the closing is a correction, also if the shift is opened again', () => {
  expect(chooseChange(stored(CLOSED), { ...GROWN, closedAt: CLOSED.closedAt })).toBe('add');
  expect(chooseChange(stored(CLOSED), GROWN)).toBe('add');
  // The second version is open, but the first one was closed.
  expect(chooseChange(stored(OPEN, 2), GROWN)).toBe('add');
});

test.each([
  ['is not zero', decimal('450')],
  ['is unknown', null],
])('sales that have vanished are not believed while the sum of the shift %s', (_what, declaredTotal) => {
  expect(chooseChange(stored(CLOSED), { ...EMPTY, declaredTotal })).toBe('refuse');
  expect(chooseChange(stored(OPEN), { ...EMPTY, closedAt: null, declaredTotal })).toBe('refuse');
});

test('with a sum of zero the empty shift is believed', () => {
  expect(chooseChange(stored(CLOSED), EMPTY)).toBe('add');
});

test('a shift whose sales have not come yet is no loss', () => {
  const late = { ...EMPTY, declaredTotal: decimal('450') };

  expect(chooseChange(undefined, late)).toBe('add');
  expect(chooseChange(stored({ ...late, closedAt: null }), late)).toBe('rewrite');
});
