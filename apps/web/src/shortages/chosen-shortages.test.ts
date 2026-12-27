import { expect, test } from 'vitest';

import { describeChoice, findChosen, keyOf, keysOf, withoutReviewed } from './chosen-shortages.ts';
import { shortageOf, shortagesIn } from './test-support/shortages.ts';

const chicken = shortageOf();
const napkins = shortageOf({ stockItemId: 'napkins', cost: '30' });
const free = shortageOf({ stockItemId: 'sauce', cost: '0' });
const all = shortagesIn([chicken, free], [napkins]);
const words = (...chosen: Parameters<typeof describeChoice>[0]) => describeChoice(chosen)?.replaceAll(/\s/g, ' ');

test('how many and how much', () => {
  expect(words()).toBeUndefined();
  expect(words(chicken)).toBe('Выбрано 1 на 282,48 ₽');
  expect(words(chicken, napkins)).toBe('Выбрано 2 на 312,48 ₽');
  expect(words(free)).toBe('Выбрано 1');
  expect(words(shortageOf({ cost: '0.001' }))).toBe('Выбрано 1 на сумму меньше копейки');
});

test('kopecks are added up exactly and rounded once', () => {
  expect(words(shortageOf({ cost: '0.004' }), shortageOf({ cost: '0.004' }))).toBe('Выбрано 2 на 0,01 ₽');
});

test('what is not in the list any more is not chosen', () => {
  expect(findChosen(all, [keyOf(napkins), 'gone', keyOf(chicken)])).toEqual([chicken, napkins]);
});

test('without the reviewed ones the sums follow, and an empty warehouse goes away', () => {
  const rest = withoutReviewed(all, [chicken, free]);
  expect(rest.warehouses.map(({ warehouseId, cost, items }) => [warehouseId, cost, items])).toEqual([['warehouse 2', '30', [napkins]]]);
  expect(rest).toMatchObject({ cost: '30', lastCountAt: all.lastCountAt });
  expect(withoutReviewed(all, keysOf(all).map((_key, index) => [chicken, free, napkins][index] ?? chicken))).toMatchObject({ cost: '0', warehouses: [] });
});
