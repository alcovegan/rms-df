import { expect, test } from 'vitest';

import { findMissingPart, type StoredGroup } from './group-content.ts';
import { groupM } from './group-m.ts';

/** Group M of ticket 07 as the database returns it: it has nothing to sell. */
const { dishes: _dishes, dishPrices: _prices, dishRecipes: _recipes, dishMatches: _matches, pointsOfSale: _points, ...rest } = groupM;
const OLD: StoredGroup = {
  ...rest,
  brands: groupM.brands.map((brand) => ({ umbrellaBrandId: null, ...brand })),
  venueBrands: groupM.venueBrands.map((link) => ({ ...link, endsOn: null })),
};

test('group M of ticket 07 gets everything that sales need, and nothing twice', () => {
  const missing = findMissingPart(OLD, groupM);

  expect(missing).toEqual({
    users: [],
    stockItems: [],
    dishes: groupM.dishes,
    dishPrices: groupM.dishPrices,
    dishRecipes: groupM.dishRecipes,
    pointsOfSale: groupM.pointsOfSale,
    dishMatches: groupM.dishMatches,
  });
  expect(findMissingPart({ ...OLD, ...missing, users: groupM.users, stockItems: groupM.stockItems }, groupM)).toBeUndefined();
});

test('a dish of the till that somebody has matched already stays with the dish that they have chosen', () => {
  const own = { tillDishCode: '00012', dishId: 'own' };

  expect(findMissingPart({ ...OLD, dishMatches: [own] }, groupM)?.dishMatches?.map(({ tillDishCode }) => tillDishCode)).toEqual(['00027']);
});

test('dishes, warehouses and ingredients that are named are there', () => {
  const [dishIds, itemIds, warehouseIds] = [groupM.dishes ?? [], groupM.stockItems, groupM.warehouses].map((rows) => new Set(rows.map(({ id }) => id)));

  for (const { dishId } of [...(groupM.dishPrices ?? []), ...(groupM.dishMatches ?? []), ...(groupM.dishRecipes ?? [])]) expect(dishIds).toContain(dishId);
  for (const { warehouseId } of groupM.pointsOfSale ?? []) expect(warehouseIds).toContain(warehouseId);
  for (const { ingredients } of groupM.dishRecipes ?? []) {
    for (const { stockItemId } of ingredients) expect(itemIds).toContain(stockItemId);
  }
});
