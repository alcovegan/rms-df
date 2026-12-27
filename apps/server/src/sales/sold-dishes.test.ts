import { decimal } from '@rms/domain';
import { describe, expect, test } from 'vitest';

import { type CalculatedSale, describeSalesOf, describeSoldDishes, type NamedLine, type SoldShift } from './shift-details.ts';

const NOON = new Date('2026-12-25T09:00:00.000Z');
const LATER = new Date('2026-12-25T12:00:00.000Z');
const SHIFT = { closedAt: LATER, loadedAt: LATER };
const FACTS = { dishes: new Map([['caesar', { id: 'caesar', name: 'Салат' }]]), matches: new Map([['12', 'caesar']]) };

const line = (quantity: string, sum: string, changes: Partial<NamedLine> = {}): NamedLine => ({ dishCode: '12', dishName: 'Цезарь', quantity: decimal(quantity), sum: decimal(sum), soldAt: NOON, ...changes });
const sale = (cost: string | null, changes: Partial<CalculatedSale> = {}): CalculatedSale => ({ soldAt: NOON, dishCode: '12', dishId: 'caesar', problem: null, cost, taken: [], costs: [], ...changes });
const shift = (lines: readonly NamedLine[], sales: readonly CalculatedSale[] | undefined): SoldShift => ({ lines, sales, shift: SHIFT });

describe('the dishes of several shifts', () => {
  test('are one row, with everything added up', () => {
    const rows = describeSoldDishes([shift([line('1', '450')], [sale('60')]), shift([line('2', '900')], [sale('130')])], FACTS);
    expect(rows).toEqual([{ dishCode: '12', dishName: 'Цезарь', dish: { id: 'caesar', name: 'Салат' }, quantity: '3', sum: '1350', cost: '190', foodCost: '14.1', problem: null }]);
  });

  test('have no cost if a part of the portions has none, and it is said why', () => {
    const rows = describeSoldDishes([shift([line('1', '450')], [sale('60')]), shift([line('2', '900')], [sale(null)])], FACTS);
    expect(rows).toMatchObject([{ quantity: '3', cost: null, foodCost: null, problem: 'no_price_yet' }]);
  });

  test('have no cost and no problem as long as one of the shifts is being calculated', () => {
    const rows = describeSoldDishes([shift([line('1', '450')], [sale('60')]), shift([line('2', '900')], undefined)], FACTS);
    expect(rows).toMatchObject([{ dish: { id: 'caesar' }, cost: null, problem: null }]);
  });
});

describe('the sales of a dish', () => {
  test('lines of one moment are one sale with all of its receipts, and a receipt without a number is not named', () => {
    const lines = [line('1', '450', { receiptNumber: 2 }), line('2', '900', { receiptNumber: 1 }), line('4', '1800', { receiptNumber: null, soldAt: null })];
    expect(describeSalesOf(shift(lines, [sale('180'), sale('240', { soldAt: LATER })]), { dishCode: '12', dishName: 'Цезарь' })).toEqual([
      { soldAt: NOON.toISOString(), receiptNumbers: [1, 2], quantity: '3', sum: '1350', cost: '180' },
      { soldAt: LATER.toISOString(), receiptNumbers: [], quantity: '4', sum: '1800', cost: '240' },
    ]);
  });

  test('sold under two names at one moment, each name has its own part', () => {
    const lines = [line('1', '450'), line('2', '900', { dishName: 'Цезарь новый' })];
    expect(describeSalesOf(shift(lines, [sale('90')]), { dishCode: '12', dishName: 'Цезарь новый' })).toMatchObject([{ quantity: '2', sum: '900', cost: '60' }]);
  });
});
