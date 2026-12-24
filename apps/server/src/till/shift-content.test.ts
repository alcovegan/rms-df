import { decimal } from '@rms/domain';
import { expect, test } from 'vitest';

import { hasSameContent, totalOf } from './shift-content.ts';
import type { SaleLine, TillShift } from './till.ts';

const line = (changes: Partial<SaleLine> = {}): SaleLine => ({
  receiptNumber: 1,
  dishCode: '0012',
  dishName: 'Борщ',
  quantity: decimal('1'),
  sum: decimal('450'),
  ...changes,
});
const TEA = line({ receiptNumber: null, dishCode: null, dishName: 'Чай', sum: decimal('90.5') });

const SHIFT: TillShift = {
  tillShiftId: 'one',
  number: 17,
  accountingDay: '2026-12-23',
  openedAt: '2026-12-23T07:00:00.000Z',
  closedAt: '2026-12-23T20:00:00.000Z',
  receiptCount: 2,
  saleLines: [line(), TEA],
};

test('the total is the exact sum of the lines', () => {
  const lines = [line({ sum: decimal('0.1') }), line({ sum: decimal('0.2') }), line({ sum: decimal('-0.05') })];

  expect(totalOf(lines).toString()).toBe('0.25');
  expect(totalOf([]).toString()).toBe('0');
});

test('the order of the lines and zeros at the end mean nothing', () => {
  const again = { ...SHIFT, saleLines: [TEA, line({ quantity: decimal('1.000'), sum: decimal('450.00') })] };

  expect(hasSameContent(SHIFT, again)).toBe(true);
});

test.each<[string, Partial<TillShift>]>([
  ['another accounting day', { accountingDay: null }],
  ['another time of opening', { openedAt: '2026-12-23T07:00:00.001Z' }],
  ['the time of closing', { closedAt: null }],
  ['one more receipt', { receiptCount: 3 }],
  ['another number', { number: 18 }],
  ['another dish for the same money', { saleLines: [line({ dishName: 'Щи' }), TEA] }],
  ['another code of the same dish', { saleLines: [line({ dishCode: '0013' }), TEA] }],
  ['another receipt', { saleLines: [line({ receiptNumber: 2 }), TEA] }],
  ['another quantity', { saleLines: [line({ quantity: decimal('2') }), TEA] }],
  ['another sum', { saleLines: [line({ sum: decimal('450.01') }), TEA] }],
  ['one line twice', { saleLines: [line(), TEA, TEA] }],
  ['no lines', { saleLines: [] }],
])('%s is a correction', (_what, change) => {
  expect(hasSameContent(SHIFT, { ...SHIFT, ...change })).toBe(false);
});
