import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';

import { calculations, compareWithOrder, decimal, type PricedQuantity } from './index.ts';

type Line = readonly [item: string, quantity: string, price: string];

function calculate(ordered: readonly Line[], received: readonly Line[]): unknown {
  const toLine = ([item, quantity, price]: Line) => ({ item, quantity, price });
  return calculations['order-comparison']?.({ ordered: ordered.map(toLine), received: received.map(toLine) });
}

test('scenario S1: half a kilogram less and ten roubles dearer', () => {
  expect(calculate([['chicken', '10', '350']], [['chicken', '9.5', '360']])).toEqual({
    items: { chicken: { received: '9.5', quantityDifference: '-0.5', prices: [{ price: '360', quantity: '9.5', priceDifference: '10' }], overpaid: '95' } },
    notOrdered: {},
    overpaid: '95',
  });
});

test('everything as agreed, written in another way', () => {
  expect(calculate([['chicken', '10.000', '350.00']], [['chicken', '10.0', '350.0']])).toMatchObject({
    items: { chicken: { received: '10', quantityDifference: '0', prices: [{ price: '350', quantity: '10', priceDifference: '0' }], overpaid: '0' } },
    overpaid: '0',
  });
});

test('an item that has not come: nothing is received, and there is no price to compare', () => {
  expect(calculate([['chicken', '10', '350']], [])).toEqual({
    items: { chicken: { received: '0', quantityDifference: '-10', prices: [], overpaid: '0' } },
    notOrdered: {},
    overpaid: '0',
  });
});

test('equal prices are one, in the order in which they first came', () => {
  const received: Line[] = [['chicken', '4', '360'], ['chicken', '2', '345'], ['chicken', '1', '360.00']];

  expect(calculate([['chicken', '10', '350']], received)).toMatchObject({
    items: { chicken: { received: '7', prices: [{ price: '360', quantity: '5' }, { price: '345', quantity: '2', priceDifference: '-5' }], overpaid: '40' } },
  });
});

test('what nobody has ordered stands apart, and its money is not in the sum', () => {
  const received: Line[] = [['garlic', '1', '200'], ['chicken', '10', '349.99'], ['garlic', '0.5', '210']];

  expect(calculate([['chicken', '10', '350']], received)).toMatchObject({
    items: { chicken: { overpaid: '-0.1' } },
    notOrdered: { garlic: { received: '1.5', prices: [{ price: '200', quantity: '1' }, { price: '210', quantity: '0.5' }] } },
    overpaid: '-0.1',
  });
});

test('the largest numbers keep all of their digits', () => {
  expect(calculate([['gold', '0.001', '0.01']], [['gold', '999999.999', '9999999.99']])).toMatchObject({ overpaid: '9999999970000.00002' });
});

test('an item that is ordered twice is refused', () => {
  expect(() => calculate([['chicken', '10', '350'], ['chicken', '1', '340']], [])).toThrow(/chicken/);
});

test.each([undefined, {}, { ordered: [] }, { ordered: [{ item: 'chicken', quantity: 10, price: '350' }], received: [] }])('input that does not fit is refused: %j', (input) => {
  expect(() => calculations['order-comparison']?.(input)).toThrow(/Expected/);
});

describe('random orders', () => {
  const ITEMS = ['chicken', 'egg', 'oil', 'garlic'];
  /** Whole thousandths and whole kopecks, few prices so that equal ones meet. */
  const amounts = fc.record({ grams: fc.integer({ min: 1, max: 20_000 }), kopecks: fc.integer({ min: 0, max: 5 }).map((step) => 35_000 + step * 25) });
  const received = fc.array(fc.tuple(fc.constantFrom(...ITEMS), amounts), { maxLength: 12 });
  const ordered = fc.uniqueArray(fc.tuple(fc.constantFrom(...ITEMS), amounts), { selector: ([item]) => item });
  const inText = (units: number, places: number) => (units / 10 ** places).toFixed(places);
  const toLine = ([stockItemId, { grams, kopecks }]: [string, { grams: number; kopecks: number }]): PricedQuantity => ({
    stockItemId,
    quantity: decimal(inText(grams, 3)),
    price: decimal(inText(kopecks, 2)),
  });

  test('nothing gets lost: every line is counted once, and the money agrees with whole numbers', async () => {
    await fc.assert(
      fc.property(ordered, received, (orderLines, receivedLines) => {
        const comparison = compareWithOrder(orderLines.map(toLine), receivedLines.map(toLine));

        const agreed = new Map(orderLines.map(([item, { kopecks }]) => [item, kopecks]));
        const more = receivedLines.reduce((sum, [item, { grams, kopecks }]) => sum + grams * (kopecks - (agreed.get(item) ?? kopecks)), 0);
        expect(comparison.overpaid.toString()).toBe(decimal(inText(more, 5)).toString());

        const gramsOf = (item: string) => receivedLines.filter(([name]) => name === item).reduce((sum, [, { grams }]) => sum + grams, 0);
        for (const [item, { grams }] of orderLines) {
          const compared = comparison.items.get(item);
          expect(compared?.received.toString()).toBe(decimal(inText(gramsOf(item), 3)).toString());
          expect(compared?.quantityDifference.toString()).toBe(decimal(inText(gramsOf(item) - grams, 3)).toString());
        }
        const others = new Set(receivedLines.map(([item]) => item).filter((item) => !agreed.has(item)));
        expect([...comparison.notOrdered.keys()]).toEqual([...others]);
      }),
    );
  });
});
