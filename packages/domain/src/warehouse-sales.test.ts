import { describe, expect, test } from 'vitest';

import { calculations } from './index.ts';

const calculate = (documents: unknown) => calculations['warehouse-sales']?.({ documents });

const line = (item: string, quantity: string, price: string) => ({ item, quantity, price });
const opening = (...lines: object[]) => ({ kind: 'stocktake', lines });
const receipt = (...lines: object[]) => ({ kind: 'goods_receipt', lines });
const recipe = (output: string, ingredients: Readonly<Record<string, string>>) => ({
  output,
  ingredients: Object.entries(ingredients).map(([item, quantity]) => ({ item, quantity })),
});
const cooking = (item: string, quantity: string, ingredients: Readonly<Record<string, string>>, output = '1') => ({
  kind: 'cooking',
  item,
  quantity,
  recipe: recipe(output, ingredients),
});
const sale = (quantity: string, ingredients: Readonly<Record<string, string>>, output = '1') => ({ kind: 'sale', quantity, recipe: recipe(output, ingredients) });
const row = (quantity: string, cost: string, averagePrice: string | null) => ({ quantity, cost, averagePrice });

test('ten portions of the caesar: the numbers of scenario S3', () => {
  const documents = [
    opening(line('chicken', '5', '340')),
    receipt(line('chicken', '9.5', '360')),
    opening(line('sauce', '2', '300')),
    sale('10', { chicken: '0.15', sauce: '0.03' }),
  ];

  expect(calculate(documents)).toEqual({
    items: { chicken: row('13', '4590.34', '353.10'), sauce: row('1.7', '510.00', '300.00') },
    sales: [{ cost: '619.66' }],
    difference: '0.00',
  });
});

describe('more is sold than there is', () => {
  // S26: 14.5 kg for 5120, all of them sold, and then one more portion.
  const SOLD_OUT = [receipt(line('chicken', '5', '340'), line('chicken', '9.5', '360')), sale('1', { chicken: '14.5' }), sale('1', { chicken: '0.15' })];

  test('the last average price counts, and the quantity goes below zero together with the cost', () => {
    expect(calculate(SOLD_OUT)).toEqual({ items: { chicken: row('-0.15', '-52.97', '353.10') }, sales: [{ cost: '5120.00' }, { cost: '52.97' }], difference: '0.00' });
  });

  test('the next delivery closes the minus at its own price, and what is left has exactly that price', () => {
    // 0.15 x 360 = 54, and 54 - 52.9655… = 1.0344…
    expect(calculate([...SOLD_OUT, receipt(line('chicken', '10', '360'))])).toMatchObject({ items: { chicken: row('9.85', '3546.00', '360.00') }, difference: '1.03' });
  });

  test('a small delivery closes a part of it', () => {
    // Four sold at 100, one of the three that are lacking comes for 130.
    expect(calculate([receipt(line('oil', '1', '100')), sale('1', { oil: '4' }), receipt(line('oil', '1', '130'))])).toEqual({
      items: { oil: row('-2', '-200.00', '100.00') },
      sales: [{ cost: '400.00' }],
      difference: '30.00',
    });
  });

  test('a minus that is closed exactly leaves nothing, and the price from before it still counts', () => {
    const closed = [receipt(line('oil', '1', '100')), sale('1', { oil: '4' }), receipt(line('oil', '3', '90'))];

    expect(calculate(closed)).toMatchObject({ items: { oil: row('0', '0.00', null) }, difference: '-30.00' });
    expect(calculate([...closed, sale('1', { oil: '1' })])).toMatchObject({ items: { oil: row('-1', '-100.00', '100.00') }, sales: [{}, { cost: '100.00' }] });
  });

  test('cooked sauce closes a minus of the sauce', () => {
    // 2 kg of sauce for 400: one closes the minus of 300, one stays for 200.
    const documents = [opening(line('sauce', '1', '300'), line('oil', '5', '100')), sale('1', { sauce: '2' }), cooking('sauce', '2', { oil: '2' })];

    expect(calculate(documents)).toMatchObject({ items: { sauce: row('1', '200.00', '200.00') }, difference: '-100.00' });
  });

  test('a crumb that is left does not decide about the price: taking does not change an average', () => {
    // A third of a kopeck for a crumb of 0.0000000001 would be rounded to a price of nothing.
    const documents = [receipt(line('oil', '3', '0.40')), sale('1', { oil: '2.9999999999' }), sale('1', { oil: '1000.0000000001' })];

    expect(calculate(documents)).toMatchObject({ items: { oil: row('-1000', '-400.00', '0.40') } });
  });

  test('a price without an end is not rounded before it is multiplied', () => {
    // 10 for 3: a rounded price of 3.3333333333 would make 9999.9999999.
    const documents = [receipt(line('oil', '1', '10'), line('oil', '2', '0')), sale('1', { oil: '3003' })];

    expect(calculate(documents)).toMatchObject({ sales: [{ cost: '10010.00' }] });
  });
});

describe('nobody has counted yet', () => {
  test('an item without any document takes nothing and has no price, the others are taken all the same', () => {
    expect(calculate([opening(line('chicken', '5', '340')), sale('10', { chicken: '0.15', sauce: '0.03' })])).toEqual({
      items: { chicken: row('3.5', '1190.00', '340.00') },
      sales: [{ cost: null }],
      difference: '0.00',
    });
  });

  test('sales before the opening balance change nothing in it', () => {
    expect(calculate([sale('1', { chicken: '1' }), opening(line('chicken', '5', '340')), sale('1', { chicken: '1' })])).toMatchObject({
      items: { chicken: row('4', '1360.00', '340.00') },
      sales: [{ cost: null }, { cost: '340.00' }],
    });
  });

  test('counted as nothing: the price of that line counts until something is there', () => {
    const counted = [opening(line('oil', '0', '340')), sale('1', { oil: '1' })];

    expect(calculate(counted)).toMatchObject({ items: { oil: row('-1', '-340.00', '340.00') }, sales: [{ cost: '340.00' }] });
    expect(calculate([...counted, receipt(line('oil', '2', '400')), sale('1', { oil: '3' })])).toMatchObject({
      items: { oil: row('-2', '-800.00', '400.00') },
      sales: [{}, { cost: '1200.00' }],
      difference: '60.00',
    });
  });

  test('a cooking that has taken nothing of an item leaves no price: selling it costs nothing', () => {
    const documents = [opening(line('oil', '1', '100')), cooking('sauce', '1', { oil: '1', salt: '0' }), sale('1', { salt: '2' })];

    expect(calculate(documents)).toMatchObject({ items: { salt: row('-2', '0.00', '0.00') }, sales: [{ cost: '0.00' }] });
  });
});

test('nothing and less than nothing take nothing and cost nothing', () => {
  expect(calculate([receipt(line('oil', '2', '100')), sale('0', { oil: '1', salt: '1' }), sale('-1', { oil: '1' })])).toEqual({
    items: { oil: row('2', '200.00', '100.00') },
    sales: [{ cost: '0.00' }, { cost: '0.00' }],
    difference: '0.00',
  });
});

describe('a cooking', () => {
  test('that a sale has left without enough takes like a sale, and its sauce keeps the money', () => {
    const documents = [receipt(line('oil', '2', '100')), sale('1', { oil: '1.5' }), cooking('sauce', '1', { oil: '2' })];

    expect(calculate(documents)).toMatchObject({ items: { oil: row('-1.5', '-150.00', '100.00'), sauce: row('1', '200.00', '200.00') } });
  });

  test.each<[string, object[]]>([
    ['without a sale', []],
    ['although a sale has taken something too', [sale('1', { oil: '0.5' })]],
    ['although a sale has taken something else', [sale('1', { salt: '5' })]],
  ])('that never had enough is refused: %s', (_what, sales) => {
    expect(() => calculate([receipt(line('oil', '1', '100'), line('salt', '1', '1')), ...sales, cooking('sauce', '1', { oil: '1.001' })])).toThrow(/not enough/);
  });
});

test('an opening balance after a document is refused, sales or not', () => {
  expect(() => calculate([receipt(line('oil', '1', '100')), sale('1', { oil: '1' }), opening(line('oil', '1', '100'))])).toThrow(/first movement/);
});

test('`warehouse-stock` knows nothing about sales', () => {
  expect(() => calculations['warehouse-stock']?.({ documents: [sale('1', { oil: '1' })] })).toThrow(/"kind"/);
});
