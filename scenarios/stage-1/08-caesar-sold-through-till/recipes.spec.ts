import { randomUUID } from 'node:crypto';

import { mappingOf } from '../../support/json.js';
import { dayAfter, recipeOf, take } from '../../support/kitchen-api.js';
import { answerText } from '../../support/kitchen-system.js';
import { dishRecipeOf, expect, test, type Trade } from '../../support/sales-system.js';
import type { Named } from '../../support/stock-api.js';
import { OLGA, PETR } from '../../support/stock-system.js';

/** Dishes with their prices, and recipes of dishes: recorded like those of preparations. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

async function shown(trade: Trade, { id }: Named) {
  const { dishes } = await trade.api.dishes();
  const dish = dishes.find((one) => one.id === id);
  if (!dish) throw new Error('The dish is not in the list');
  return dish;
}

test('dishes come by name, with the price of today', async ({ shop, stock, trade }) => {
  const { today, dishes: before } = await trade.api.dishes();
  expect(today).toBe(await trade.kitchen.api.today());
  const dish = shop.bareDish({ price: '400' });
  expect(await shown(trade, dish)).toEqual({ id: dish.id, name: dish.name, brandName: 'Лукошко Пицца', price: '400', recipes: [] });

  trade.price(dish, '450.5', dayAfter(today, -1));
  trade.price(dish, '999', dayAfter(today, 1));
  expect((await shown(trade, dish)).price, 'neither the earlier one nor that of tomorrow').toBe('450.5');
  trade.price(dish, '460', today);
  expect((await shown(trade, dish)).price, 'begins today').toBe('460');

  const { dishes } = await trade.api.dishes();
  expect(dishes).toHaveLength(before.length + 1);
  const names = dishes.map(({ name }) => name);
  // The database sorts by its own rules, so only names that every rule sorts the same way are compared.
  const caesar = names.findIndex((name) => name.startsWith('Салат'));
  expect(names.indexOf('Паста карбонара')).toBeLessThan(caesar);
  expect(names.indexOf(dish.name)).toBeLessThan(names.indexOf('Паста карбонара'));
  expect((await stock.api.ask('/api/dishes')).status).toBe(200);
});

test('a dish without a price yet has null and no zero', async ({ trade }) => {
  const { today } = await trade.api.dishes();
  const dish = trade.dish();
  const later = trade.dish();
  // The usual price of a scenario begins long ago. Here only the one of tomorrow is left.
  trade.forgetPrices(later);
  trade.price(later, '100', dayAfter(today, 1));
  expect((await shown(trade, dish)).price).toBe('450');
  expect((await shown(trade, later)).price).toBeNull();
});

test('a recipe of a dish is recorded once, with an entry of the journal that says for how many portions', async ({ shop, stock, trade }) => {
  const [oil, sauce] = [await shop.goods('l'), await shop.preparation()];
  const dish = shop.bareDish();
  const [olga, petr] = [await stock.user(OLGA), await stock.user(PETR)];
  const recipe = dishRecipeOf(dish, [take(oil, '0.15'), take(sauce, '0.03')], { validFrom: '2026-02-01', output: '4' });

  const answers = [await trade.api.sendRecipe(recipe, olga), await trade.api.sendRecipe({ ...recipe, output: '4.0' }, olga)];
  expect(answers.map(({ status, body }) => [status, body])).toEqual([[201, { id: recipe.id }], [200, { id: recipe.id }]]);
  for (const other of [{ ...recipe, output: '5' }, { ...recipe, dishId: shop.bareDish().id }]) {
    expect(await trade.api.sendRecipe(other, olga)).toMatchObject({ status: 409, body: { error: 'recorded_differently' } });
  }
  expect(await trade.api.sendRecipe(recipe, petr)).toMatchObject({ status: 409, body: { error: 'recorded_differently' } });
  const { dishId: _dish, ...rest } = recipe;
  expect(await trade.api.sendRecipe({ ...rest, preparationId: sauce.id }, olga), 'the same id for a preparation').toMatchObject({ status: 409 });

  const { recipes } = await shown(trade, dish);
  expect(recipes).toMatchObject([{ id: recipe.id, validFrom: '2026-02-01', output: '4', userName: OLGA }]);
  expect(recipes[0]?.ingredients).toHaveLength(2);
  expect(recipes[0]?.ingredients).toEqual(
    expect.arrayContaining([
      { stockItemId: oil.id, name: oil.name, unit: 'l', kind: 'goods', quantity: '0.15' },
      { stockItemId: sauce.id, name: sauce.name, unit: 'kg', kind: 'preparation', quantity: '0.03' },
    ]),
  );

  const [entry, ...others] = await trade.api.recipeEntriesOf(dish);
  expect(others).toEqual([]);
  expect(entry).toMatchObject({ action: 'recipe_recorded', userName: OLGA, validFrom: '2026-02-01', dish: { name: dish.name, portions: '4' } });
  for (const field of ['preparation', 'documentId', 'warehouseName', 'happenedAt']) expect(entry).not.toHaveProperty(field);
  const lines = entry?.['lines'];
  if (!Array.isArray(lines)) throw new Error('The entry names the ingredients');
  expect(new Set(lines.map((line: unknown) => mappingOf(line)['quantity']))).toEqual(new Set(['0.03', '0.15']));
  expect((await trade.kitchen.api.preparations()).some(({ id }) => id === dish.id), 'a dish is no preparation').toBe(false);
});

test('recipes of a dish: the newest date first, of the same date the later recorded one first', async ({ shop, trade }) => {
  const oil = await shop.goods('l');
  const dish = shop.bareDish();
  for (const [validFrom, quantity] of [['2026-03-01', '1'], ['2099-01-01', '2'], ['2026-03-01', '3'], ['2026-01-01', '4']] as const) {
    await shop.recipe(dish, [take(oil, quantity)], { validFrom });
  }
  const { recipes } = await shown(trade, dish);
  expect(recipes.map(({ validFrom, ingredients }) => [validFrom, ingredients[0]?.quantity])).toEqual([
    ['2099-01-01', '2'],
    ['2026-03-01', '3'],
    ['2026-03-01', '1'],
    ['2026-01-01', '4'],
  ]);
});

test('what is refused leaves nothing behind', async ({ shop, stock, trade }) => {
  const [oil, sauce] = [await shop.goods('l'), await shop.preparation()];
  const dish = shop.bareDish();
  const other = shop.bareDish();
  const user = await stock.user();
  const right = dishRecipeOf(dish, [take(oil, '1')]);
  const { dishId: _dish, ...nobody } = right;
  const refusals: Readonly<Record<string, readonly [unknown, number, string]>> = {
    'a dish and a preparation at once': [{ ...right, preparationId: sauce.id }, 400, 'invalid_request'],
    'neither of them': [nobody, 400, 'invalid_request'],
    'an unknown dish': [{ ...right, dishId: randomUUID() }, 404, 'not_found'],
    'an unknown ingredient': [{ ...right, ingredients: [take({ id: randomUUID(), name: '' }, '1')] }, 404, 'not_found'],
    'a dish as an ingredient': [{ ...right, ingredients: [take(other, '1')] }, 404, 'not_found'],
    'a dish in place of a preparation': [recipeOf(dish, '1', [take(oil, '1')]), 404, 'not_found'],
    'a preparation in place of a dish': [{ ...right, dishId: sauce.id }, 404, 'not_found'],
    'no portions': [{ ...right, output: '0' }, 400, 'invalid_request'],
    'four decimal places': [{ ...right, ingredients: [take(oil, '0.0001')] }, 400, 'invalid_request'],
    'an ingredient twice': [{ ...right, ingredients: [take(oil, '1'), take(oil, '2')] }, 400, 'invalid_request'],
    'no ingredients': [{ ...right, ingredients: [] }, 400, 'invalid_request'],
    'a day that does not exist': [{ ...right, validFrom: '2026-02-30' }, 400, 'invalid_request'],
  };
  await trade.kitchen.expectNoTrace(async () => {
    for (const [what, [body, status, error]] of Object.entries(refusals)) {
      const answer = await trade.api.sendRecipe(body, user);
      expect.soft([answer.status, answer.body], `${what}: ${answerText(answer)}`).toEqual([status, { error }]);
    }
    expect(await trade.api.sendRecipe(right, undefined)).toMatchObject({ status: 401, body: { error: 'user_unknown' } });
  });
});
