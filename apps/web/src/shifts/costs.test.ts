import { describe, expect, test } from 'vitest';

import { formatCalculatedMoney, formatPercent, formatPortions } from '../lib/format.ts';
import { formatQuantity, isBelowZero } from '../stock/format.ts';
import { askShift, findCorrections } from './ask-shift.ts';
import type { Costing } from './ask-shifts.ts';
import { viewCosts } from './costs.ts';
import { dishProblems } from './texts.ts';

const plain = (text: string) => text.replaceAll(/\s/g, ' ');
const costing = (changes: Partial<Costing> = {}): Costing => ({ state: 'calculated', cost: '619.6551724138', foodCost: '13.8', revenueWithoutCost: '0', ...changes });

describe('the cost of a shift', () => {
  test.each<[string, Costing, number, object]>([
    ['is complete', costing(), 1, { state: 'known', cost: '619.6551724138', foodCost: '13.8', revenueWithoutCost: undefined }],
    ['is not complete', costing({ revenueWithoutCost: '180.5' }), 1, { state: 'known', revenueWithoutCost: '180.5' }],
    ['is unknown, and that is not nothing', costing({ cost: null, foodCost: null, revenueWithoutCost: '4500' }), 1, { state: 'unknown' }],
    ['is on its way', costing({ state: 'calculating', cost: null, foodCost: null }), 1, { state: 'calculating' }],
  ])('%s', (_what, given, receiptCount, expected) => {
    expect(viewCosts(given, receiptCount)).toMatchObject(expected);
  });

  test('is nothing to speak about if nothing was sold, or if the server does not tell it', () => {
    expect(viewCosts(costing({ cost: null, foodCost: null }), 0)).toBeUndefined();
    expect(viewCosts(undefined, 1)).toBeUndefined();
  });
});

test.each([
  [formatCalculatedMoney('619.6551724138'), '619,66 ₽'],
  [formatCalculatedMoney('620'), '620,00 ₽'],
  [formatPercent('12'), '12,0 %'],
  [formatPercent('13.8'), '13,8 %'],
  [formatPortions('1'), '1 порция'],
  [formatPortions('3'), '3 порции'],
  [formatPortions('10'), '10 порций'],
  [formatPortions('21'), '21 порция'],
  [formatPortions('0.35'), '0,35 порции'],
  [formatPortions('1.0'), '1 порция'],
  [formatQuantity('-0.15', 'kg'), '-0,15 кг'],
  [formatQuantity('-0.0004', 'kg'), 'минус меньше 0,001 кг'],
])('%s', (shown, expected) => {
  expect(plain(shown)).toBe(expected);
});

test('only what is less than nothing is below zero', () => {
  expect((['-0.0000000001', '-3', '-0.00', '0', '1'] as const).map(isBelowZero)).toEqual([true, true, false, false, false]);
});

test('every version after the first one is a correction, with what was there before it', () => {
  const version = (number: number, loadedAt: string, total: `${number}`) => ({ version: number, loadedAt, receiptCount: 100 + number, total });
  const versions = [version(3, 'C', '84100'), version(2, 'B', '84500'), version(1, 'A', '83900')];

  expect(findCorrections(versions)).toEqual([
    { at: 'C', previousTotal: '84500', previousReceiptCount: 102 },
    { at: 'B', previousTotal: '83900', previousReceiptCount: 101 },
  ]);
  expect(findCorrections(versions.slice(2))).toEqual([]);
});

test('a shift that nobody knows is an answer, whether the id could be one or not', async () => {
  for (const [status, error] of [[404, 'not_found'], [400, 'invalid_request']] as const) {
    expect(await askShift(async () => Response.json({ error }, { status }), '242')).toEqual({ state: 'answered', data: null });
  }
});

test('every reason for a missing cost says what to do', () => {
  const advice = /[а-яё]+(йте|ите|ьте)(?![а-яё])/i;
  for (const { advice: text } of Object.values(dishProblems)) expect(text).toMatch(advice);
});
