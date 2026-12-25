import { describe, expect, test } from 'vitest';

import type { Recipe } from '../recipes/ask-preparations.ts';
import type { Choices, StockRow } from '../stock/ask-stock.ts';
import { type EnteredCooking, findCookingMistakes, findNeeds, toCookingBody } from './entered-cooking.ts';

const CHOICES: Choices = {
  users: [{ id: 'anna', name: 'Анна Волкова', position: 'управляющий' }],
  warehouses: [{ id: 'pizza', name: 'Склад пиццы на Речной', venueName: null }],
  stockItems: [
    { id: 'oil', name: 'Масло оливковое', unit: 'l', kind: 'goods' },
    { id: 'sauce', name: 'Соус «Цезарь»', unit: 'kg', kind: 'preparation' },
  ],
};
/** 1.2 l of oil and 10 eggs make 3 kg. */
const RECIPE: Recipe = {
  id: 'recipe',
  validFrom: '2026-01-01',
  output: '3',
  userName: 'Ольга Соколова',
  ingredients: [
    { stockItemId: 'oil', name: 'Масло оливковое', unit: 'l', quantity: '1.2' },
    { stockItemId: 'egg', name: 'Яйцо', unit: 'piece', quantity: '10' },
  ],
};
const ENTERED: EnteredCooking = { userId: 'anna', warehouseId: 'pizza', preparationId: 'sauce', quantity: '1,5' };

function stockOf(quantities: Readonly<Record<string, StockRow['quantity']>>): StockRow[] {
  return Object.entries(quantities).map(([stockItemId, quantity]) => ({ stockItemId, name: stockItemId, unit: 'kg', quantity, cost: '1', averagePrice: '1' }));
}
const needsOf = (quantity: string, stock?: StockRow[]) =>
  findNeeds(RECIPE, quantity, stock).map(({ stockItemId, needed, available, isLacking }) =>
    [stockItemId, needed?.toString() ?? '?', available?.toString() ?? '?', isLacking ? 'lacking' : 'enough'].join(' '),
  );

describe('what a cooking takes', () => {
  test('in proportion to what has come out, exactly as much as there is is enough', () => {
    expect(needsOf('1,5', stockOf({ oil: '0.6', egg: '4.9999' }))).toEqual(['oil 0.6 0.6 enough', 'egg 5 4.9999 lacking']);
  });

  test('what has never been in the warehouse is lacking', () => {
    expect(needsOf('3', stockOf({ egg: '10' }))).toEqual(['oil 1.2 0 lacking', 'egg 10 10 enough']);
  });

  test.each(['', '1,', 'abc', '0'])('nothing is lacking while "%s" is not a quantity', (quantity) => {
    expect(needsOf(quantity, stockOf({ oil: '0' }))).toEqual(['oil ? 0 enough', 'egg ? 0 enough']);
  });

  test('nobody knows what is lacking before the stock has come', () => {
    expect(needsOf('3')).toEqual(['oil 1.2 ? enough', 'egg 10 ? enough']);
  });
});

describe('mistakes', () => {
  const find = (changes: Partial<EnteredCooking> = {}, recipe: Recipe | undefined = RECIPE, stock = stockOf({ oil: '9', egg: '99' })) => {
    const entered = { ...ENTERED, ...changes };
    return findCookingMistakes(entered, CHOICES, recipe, recipe ? findNeeds(recipe, entered.quantity, stock) : []);
  };

  test('there are none', () => {
    expect(find()).toEqual({ isUserMissing: false, isWarehouseMissing: false, count: 0 });
  });

  test('of an empty form', () => {
    expect(find({ userId: '', warehouseId: '', preparationId: '', quantity: '' })).toMatchObject({ preparation: 'missing', quantity: 'missing', count: 4 });
  });

  test('goods are not cooked', () => {
    expect(find({ preparationId: 'oil' })).toMatchObject({ preparation: 'missing', count: 1 });
  });

  test('without a recipe and without enough ingredients nothing is sent', () => {
    expect(findCookingMistakes(ENTERED, CHOICES, undefined, [])).toMatchObject({ preparation: 'no_recipe', count: 1 });
    expect(find({}, RECIPE, stockOf({ oil: '0.5', egg: '5' }))).toMatchObject({ quantity: 'lacking', count: 1 });
  });
});

test('the body has the recipe that was shown and the number with a point', () => {
  expect(toCookingBody('id', 'moment', ENTERED, RECIPE.id)).toEqual({
    id: 'id',
    warehouseId: 'pizza',
    happenedAt: 'moment',
    preparationId: 'sauce',
    quantity: '1.5',
    recipeId: 'recipe',
  });
});
