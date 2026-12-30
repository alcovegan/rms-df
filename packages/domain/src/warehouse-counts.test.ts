import { expect, test } from 'vitest';

import { calculations } from './index.ts';

/** The calculation `warehouse-counts` by its name. The numbers are counted by hand from the words of the contract. */

const line = (item: string, quantity: string, price: string) => ({ item, quantity, price });
const receipt = (...lines: object[]) => ({ kind: 'goods_receipt', lines });
const opening = (...lines: object[]) => ({ kind: 'stocktake', lines });
const count = (quantities: Readonly<Record<string, string>>) => ({
  kind: 'stock_count',
  lines: Object.entries(quantities).map(([item, quantity]) => ({ item, quantity })),
});
const recipe = (quantities: Readonly<Record<string, string>>, output = '1') => ({
  output,
  ingredients: Object.entries(quantities).map(([item, quantity]) => ({ item, quantity })),
});
const sale = (quantity: string, quantities: Readonly<Record<string, string>>, output?: string) => ({ kind: 'sale', quantity, recipe: recipe(quantities, output) });
const cooking = (item: string, quantity: string, quantities: Readonly<Record<string, string>>) => ({ kind: 'cooking', item, quantity, recipe: recipe(quantities) });
const found = (bookQuantity: string, quantityDifference: string, costDifference: string) => ({ bookQuantity, quantityDifference, costDifference });

function calculate(...documents: object[]): unknown {
  return calculations['warehouse-counts']?.({ documents });
}

/** S4: 14.5 kg for 5120, and 10.5 kg of them are sold for 3707.5862068966. */
const FOUR_KILOGRAMS = [opening(line('chicken', '5', '340')), receipt(line('chicken', '9.5', '360')), sale('70', { chicken: '0.15' })];
/** 3 l for 200: an average that never ends. */
const THREE_LITRES = receipt(line('oil', '1', '100'), line('oil', '2', '50'));

test('S4: 0.8 kg are missing for 282.48, and the average price stays', () => {
  expect(calculate(...FOUR_KILOGRAMS, count({ chicken: '3.2' }))).toEqual({
    items: { chicken: { quantity: '3.2', cost: '1129.93', averagePrice: '353.10' } },
    sales: [{ cost: '3707.59' }],
    difference: '0.00',
    counts: [{ chicken: found('4', '-0.8', '-282.48') }],
  });
});

test.each<[string, object[], object, string | undefined]>([
  ['a surplus comes at the last average price', [...FOUR_KILOGRAMS, count({ chicken: '4.5' })], found('4', '0.5', '176.55'), '1588.97'],
  ['exactly what the books say changes nothing', [...FOUR_KILOGRAMS, count({ chicken: '4' })], found('4', '0', '0.00'), '1412.41'],
  ['if nothing is left, all of the money is missing', [...FOUR_KILOGRAMS, count({ chicken: '0' })], found('4', '-4', '-1412.41'), '0.00'],
])('%s', (_what, documents, difference, cost) => {
  expect(calculate(...documents)).toMatchObject({ items: { chicken: { cost } }, counts: [{ chicken: difference }] });
});

test('a minus is closed with exactly its own money, and what is there comes at the last average price', () => {
  const sold = [receipt(line('oil', '1', '100')), sale('1', { oil: '3' })];

  expect(calculate(...sold, count({ oil: '1.5' }))).toMatchObject({
    items: { oil: { quantity: '1.5', cost: '150.00', averagePrice: '100.00' } },
    difference: '0.00',
    counts: [{ oil: found('-2', '3.5', '350.00') }],
  });
  // A delivery after the count meets no minus any more.
  expect(calculate(...sold, count({ oil: '0' }), receipt(line('oil', '1', '200')))).toMatchObject({
    items: { oil: { cost: '200.00' } },
    difference: '0.00',
    counts: [{ oil: found('-2', '2', '200.00') }],
  });
});

test('the price is the last average, never that of a crumb, and no count changes it', () => {
  // 0.0000000001 l is left for 0.0000000067.
  const crumb = [THREE_LITRES, sale('8.9999999997', { oil: '1' }, '3')];
  expect(calculate(...crumb, count({ oil: '1000' }))).toMatchObject({ counts: [{ oil: found('0.0000000001', '999.9999999999', '66666.67') }] });
  expect(calculate(THREE_LITRES, count({ oil: '0' }), count({ oil: '1.5' }))).toMatchObject({ counts: [{}, { oil: found('0', '1.5', '100.00') }] });
  // The crumb is counted down to a thousandth, 3 more are sold than there are, and they still cost the last average.
  expect(calculate(THREE_LITRES, count({ oil: '0.001' }), sale('1', { oil: '3.001' }))).toMatchObject({ sales: [{ cost: '200.07' }] });
});

test('goods opened with nothing at a price are found at that price, and what never had one for nothing', () => {
  expect(calculate(opening(line('oil', '0', '340')), count({ oil: '2' }), sale('1', { oil: '3' }))).toMatchObject({
    items: { oil: { quantity: '-1', cost: '-340.00' } },
    counts: [{ oil: found('0', '2', '680.00') }],
  });
  expect(calculate(cooking('sauce', '1', { salt: '0' }), count({ salt: '5' }))).toMatchObject({ counts: [{ salt: found('0', '5', '0.00') }] });
});

test('nobody can count what no document has touched', () => {
  const goods = receipt(line('oil', '1', '100'));
  expect(() => calculate(goods, count({ salt: '1' }))).toThrow(/opening balance/);
  expect(() => calculate(goods, sale('1', { salt: '1' }), count({ salt: '0' }))).toThrow(/opening balance/);
  expect(() => calculate(count({ oil: '1' }), goods)).toThrow(/opening balance/);
});

test('a cooking may be short because of a count, but not if there was too little without it as well', () => {
  const ten = opening(line('oil', '10', '100'));
  expect(calculate(ten, count({ oil: '5' }), cooking('sauce', '8', { oil: '1' }))).toMatchObject({
    items: { oil: { quantity: '-3', cost: '-300.00' }, sauce: { quantity: '8', cost: '800.00' } },
  });
  expect(calculate(ten, count({ oil: '12' }), cooking('sauce', '12', { oil: '1' }))).toMatchObject({ items: { oil: { quantity: '0' } } });
  expect(() => calculate(ten, count({ oil: '7' }), cooking('sauce', '11', { oil: '1' }))).toThrow(/not enough/);
  // What a cooking has taken before the count is gone, whatever was sold.
  expect(() => calculate(ten, cooking('sauce', '8', { oil: '1' }), count({ oil: '1' }), cooking('sauce', '3', { oil: '1' }))).toThrow(/not enough/);
});

test('the earlier calculations do not know a count', () => {
  const documents = [receipt(line('oil', '1', '100')), count({ oil: '1' })];
  for (const name of ['warehouse-stock', 'warehouse-sales']) expect(() => calculations[name]?.({ documents })).toThrow(/"kind"|"price"/);
});

test('every count tells only what it has found itself, also if the same item was counted twice', () => {
  const goods = opening(line('oil', '10', '100'), line('salt', '5', '20'));

  expect(calculate(goods, count({ oil: '9', salt: '4' }), count({ oil: '7' }))).toMatchObject({
    counts: [{ oil: found('10', '-1', '-100.00'), salt: found('5', '-1', '-20.00') }, { oil: found('9', '-2', '-200.00') }],
  });
});

test('what a count has found on top may be cooked, although a sale has taken a part of it since', () => {
  // 12 for 1200 are found and 5 sold. The cooking takes the 7 that are there and 4 more at 100.
  const documents = [opening(line('oil', '10', '100')), count({ oil: '12' }), sale('5', { oil: '1' }), cooking('sauce', '11', { oil: '1' })];

  expect(calculate(...documents)).toMatchObject({ items: { oil: { quantity: '-4', cost: '-400.00' }, sauce: { quantity: '11', cost: '1100.00' } } });
});
