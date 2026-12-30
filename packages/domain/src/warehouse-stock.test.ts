import { describe, expect, test } from 'vitest';

import { calculations } from './index.ts';

const calculate = (documents: unknown) => calculations['warehouse-stock']?.({ documents });

const line = (item: string, quantity: string, price: string) => ({ item, quantity, price });
const opening = (...lines: object[]) => ({ kind: 'stocktake', lines });
const receipt = (...lines: object[]) => ({ kind: 'goods_receipt', lines });
const cooking = (item: string, quantity: string, output: string, ingredients: Readonly<Record<string, string>>) => ({
  kind: 'cooking',
  item,
  quantity,
  recipe: { output, ingredients: Object.entries(ingredients).map(([name, amount]) => ({ item: name, quantity: amount })) },
});

test('ingredients for 600 roubles become 2 kg of sauce at 300: the numbers of scenario S2', () => {
  const goods = opening(line('oil', '2', '250'), line('egg', '10', '12'), line('parmesan', '0.1', '1000'), line('mustard', '0.1', '300'), line('lemon', '0.2', '250'));
  const sauce = cooking('sauce', '2', '2', { oil: '1.2', egg: '10', parmesan: '0.1', mustard: '0.1', lemon: '0.2' });

  const nothing = { quantity: '0', cost: '0.00', averagePrice: null };
  expect(calculate([goods, sauce])).toEqual({
    items: {
      oil: { quantity: '0.8', cost: '200.00', averagePrice: '250.00' },
      egg: nothing,
      parmesan: nothing,
      mustard: nothing,
      lemon: nothing,
      sauce: { quantity: '2', cost: '600.00', averagePrice: '300.00' },
    },
  });
});

test('nothing has happened', () => {
  expect(calculate([])).toEqual({ items: {} });
});

test('taken and made are different numbers, and half of the output takes half', () => {
  // 1.025 kg of 2.05 for 102.5.
  expect(calculate([receipt(line('oil', '3', '100')), cooking('sauce', '1', '2', { oil: '2.05' })])).toEqual({
    items: { oil: { quantity: '1.975', cost: '197.50', averagePrice: '100.00' }, sauce: { quantity: '1', cost: '102.50', averagePrice: '102.50' } },
  });
});

test('a preparation inside of another one brings its price along', () => {
  const documents = [
    receipt(line('oil', '2', '250'), line('garlic', '1', '400')),
    cooking('garlic oil', '1', '1', { oil: '1', garlic: '0.15' }),
    cooking('dressing', '1', '1', { 'garlic oil': '0.5', oil: '0.1' }),
  ];

  // 250 + 60 = 310, and 155 + 25 = 180.
  expect(calculate(documents)).toMatchObject({
    items: { 'garlic oil': { quantity: '0.5', cost: '155.00' }, dressing: { quantity: '1', cost: '180.00' }, oil: { quantity: '0.9', cost: '225.00' } },
  });
});

describe('refuses', () => {
  const oil = receipt(line('oil', '1', '100'));

  test.each<[string, unknown, RegExp]>([
    ['more than there is', [oil, cooking('sauce', '1', '1', { oil: '1.001' })], /not enough/],
    ['an ingredient that comes later', [cooking('sauce', '1', '1', { oil: '1' }), oil], /not enough/],
    ['a preparation out of itself', [oil, cooking('sauce', '1', '1', { oil: '1', sauce: '1' })], /not enough/],
    ['an opening balance after a cooking', [oil, cooking('sauce', '1', '1', { oil: '1' }), opening(line('sauce', '1', '1'))], /first movement/],
    ['an output of nothing', [oil, cooking('sauce', '1', '0', { oil: '1' })], /[Zz]ero/],
    ['less than nothing', [oil, cooking('sauce', '-1', '1', { oil: '1' })], /less than zero/],
    ['a negative ingredient', [oil, cooking('sauce', '1', '1', { oil: '-1' })], /less than zero/],
    ['an unknown kind', [{ kind: 'gift', lines: [] }], /"kind"/],
    ['no lines', [{ kind: 'goods_receipt' }], /"lines"/],
    ['no recipe', [{ kind: 'cooking', item: 'sauce', quantity: '1' }], /"output"/],
    ['no list', undefined, /"documents"/],
  ])('%s', (_what, documents, reason) => {
    expect(() => calculate(documents)).toThrow(reason);
  });
});

test('less than nothing cannot be made, not even out of nothing', () => {
  expect(() => calculate([cooking('sauce', '-1', '1', {})])).toThrow(/make less than zero/);
});
