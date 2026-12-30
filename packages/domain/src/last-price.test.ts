import { expect, test } from 'vitest';

import { calculateWarehouse, decimal, type HistoryEntry, lastPriceOf } from './index.ts';

const OIL = 'oil';
const at = (minute: number) => new Date(Date.UTC(2026, 11, 1, 10, minute));
const deliver = (order: number, quantity: string, price: string): HistoryEntry => ({
  kind: order === 1 ? 'stocktake' : 'goods_receipt',
  happenedAt: at(order),
  recordingOrder: order,
  lineNumber: 1,
  stockItemId: OIL,
  quantity: decimal(quantity),
  price: decimal(price),
});
const sell = (minute: number, quantity: string): HistoryEntry => ({ kind: 'sale', happenedAt: at(minute), tillShiftId: '1', dishCode: '1', ingredients: [{ stockItemId: OIL, quantity: decimal(quantity) }] });

function lastPrice(...entries: readonly HistoryEntry[]): string | undefined {
  const balance = calculateWarehouse(entries).balances.get(OIL);
  const price = balance && lastPriceOf(balance);
  return price?.cost.dividedBy(price.quantity).toString();
}

test('the last price is the average after the last delivery, whatever has been sold since', () => {
  expect(lastPrice(deliver(1, '4', '80'), deliver(2, '6', '100'))).toBe('92');
  expect(lastPrice(deliver(1, '4', '80'), deliver(2, '6', '100'), sell(3, '10'))).toBe('92');
  expect(lastPrice(deliver(1, '4', '80'), deliver(2, '6', '100'), sell(3, '14'))).toBe('92');
  expect(lastPrice(deliver(1, '10', '100.4'), sell(2, '9.9999999999'))).toBe('100.4');
});

test('a price written down with a quantity of nothing is one too, and without any document there is none', () => {
  expect(lastPrice(deliver(1, '0', '100'))).toBe('100');
  expect(lastPrice(sell(1, '1'))).toBeUndefined();
});

const count = (minute: number, quantity: string): HistoryEntry => ({ kind: 'stock_count', happenedAt: at(minute), recordingOrder: minute, lineNumber: 1, stockItemId: OIL, quantity: decimal(quantity) });

test('a delivery that closes only a part of a minus leaves the price as it was: nothing of it has ever been in stock', () => {
  expect(lastPrice(deliver(1, '0', '340'), sell(2, '5'), deliver(3, '2', '400'))).toBe('340');
});

test('a line about nothing brings no price once there has been something in stock', () => {
  const entries = [deliver(1, '1', '100'), sell(2, '1'), deliver(3, '0', '500')];

  expect(lastPrice(...entries)).toBe('100');
  expect(calculateWarehouse(entries).balances.get(OIL)?.priceOfNothing).toBeUndefined();
});

test('a count that finds nothing where nothing has ever been keeps no price: that of the next line about nothing counts', () => {
  expect(lastPrice(deliver(1, '0', '340'), count(2, '0'), deliver(3, '0', '400'))).toBe('400');
});
