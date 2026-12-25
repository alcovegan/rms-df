import { randomUUID } from 'node:crypto';

import { databaseClock, readRows } from '../../support/database.js';
import { mappingOf } from '../../support/json.js';
import { cookingOf, costOf, dayAfter, type Recipe, type RecipeBody, recipeOf, take } from '../../support/kitchen-api.js';
import { answerText, expect, type Kitchen, SAUCE, test } from '../../support/kitchen-system.js';
import { parseUtcTime, type StatusAnswer } from '../../support/status-api.js';
import { documentLine, documentOf, minutesAgo, type Named } from '../../support/stock-api.js';
import { ANNA, OLGA, PETR } from '../../support/stock-system.js';

/** What a recipe says, from which day, and what it may not say. */
test.describe.configure({ mode: 'default', timeout: 90_000 });

const CREATED = 201;
const REPEATED = 200;
const MOST_INGREDIENTS = 50;

function said({ status, body }: StatusAnswer): { status: number; body: unknown } {
  return { status, body };
}
function refusal(status: number, error: string): { status: number; body: unknown } {
  return { status, body: { error } };
}
const WRONG = refusal(400, 'invalid_request');
const NOT_FOUND = refusal(404, 'not_found');
const CIRCLE = refusal(409, 'recipe_in_circle');
const NO_RECIPE = refusal(409, 'no_recipe');
const CHANGED = refusal(409, 'recipe_changed');

/** The till stands in Moscow, and the days of the venue are its days. */
function atVenue(day: string, time: string): string {
  return new Date(`${day}T${time}+03:00`).toISOString();
}

async function recipesOf(kitchen: Kitchen, preparation: Named): Promise<readonly Recipe[]> {
  return (await kitchen.preparationNamed(preparation.name)).recipes;
}

function datesOf(recipes: readonly { readonly validFrom: string }[]): string[] {
  return recipes.map(({ validFrom }) => validFrom);
}

test('a recorded recipe is shown with everything it says, who recorded it and when', async ({ kitchen, stock }) => {
  const [oil, eggs] = await Promise.all([kitchen.goods('l'), kitchen.goods('piece')]);
  const [inner, sauce] = await Promise.all([kitchen.preparation('l'), kitchen.preparation()]);
  const petr = await stock.user(PETR);
  const recipe = recipeOf(sauce, '2', [take(oil, '1.250'), take(eggs, '10'), take(inner, '0.001')], { validFrom: '2026-01-01' });

  const startedAt = databaseClock(stock.container);
  const answer = await kitchen.api.sendRecipe(recipe, petr);
  const finishedAt = databaseClock(stock.container);

  expect(said(answer)).toEqual({ status: CREATED, body: { id: recipe.id } });
  const all = await kitchen.api.preparations();
  expect(all.map(({ name }) => name), 'by name').toEqual(all.map(({ name }) => name).toSorted((one, other) => one.localeCompare(other, 'ru')));
  const shown = await kitchen.preparationNamed(sauce.name);
  expect(shown).toMatchObject({ id: sauce.id, unit: 'kg' });
  const [first, ...others] = shown.recipes;
  expect(others).toEqual([]);
  expect(first).toMatchObject({ id: recipe.id, validFrom: '2026-01-01', output: '2', userName: PETR });
  const ingredients = [
    { stockItemId: oil.id, name: oil.name, unit: 'l', kind: 'goods', quantity: '1.25' },
    { stockItemId: eggs.id, name: eggs.name, unit: 'piece', kind: 'goods', quantity: '10' },
    { stockItemId: inner.id, name: inner.name, unit: 'l', kind: 'preparation', quantity: '0.001' },
  ];
  expect(first?.ingredients).toHaveLength(ingredients.length);
  expect(first?.ingredients).toEqual(expect.arrayContaining(ingredients));
  // The clock of the server is three hours off, so a time from there would not fit in.
  const recordedAt = parseUtcTime(first?.recordedAt);
  expect(recordedAt).toBeGreaterThanOrEqual(startedAt - 1);
  expect(recordedAt).toBeLessThanOrEqual(finishedAt + 1);
  expect((await kitchen.preparationNamed(inner.name)).recipes, 'a preparation without a recipe is there too').toEqual([]);
});

test('goods and preparations are told apart, and a preparation is not bought', async ({ kitchen, stock }) => {
  const [oil, sauce, user] = await Promise.all([kitchen.goods('l'), kitchen.preparation(), stock.user()]);
  const { body } = await stock.api.ask('/api/stock-items');
  expect(body).toMatchObject({
    stockItems: expect.arrayContaining([
      { id: oil.id, name: oil.name, unit: 'l', kind: 'goods' },
      { id: sauce.id, name: sauce.name, unit: 'kg', kind: 'preparation' },
    ]) as unknown,
  });
  expect((await kitchen.api.preparations()).map(({ id }) => id)).not.toContain(oil.id);

  const warehouse = stock.newWarehouse();
  const bought = documentOf(warehouse, [documentLine(oil, '1', '250'), documentLine(sauce, '1', '300')]);
  await kitchen.expectNoTrace(async () => {
    expect(said(await stock.api.send('goods_receipt', bought, user))).toEqual(WRONG);
  });
  // Without the preparation it is a receipt, and with a stocktake the sauce comes into the warehouse.
  await stock.record('goods_receipt', { ...bought, lines: bought.lines.slice(0, 1) }, user);
  await stock.record('stocktake', documentOf(warehouse, [documentLine(sauce, '1', '300')]), user);
  expect(await stock.api.stock(warehouse)).toHaveLength(2);
});

test.describe('the recipe of the day', () => {
  interface Dated {
    readonly warehouse: Named;
    readonly sauce: Named;
    /** One litre of oil at 100 for every unit of the number: the cost of a cooking tells which recipe it was. */
    readonly recipe: (litres: number, validFrom: string) => Promise<RecipeBody>;
    readonly cookAt: (recipe: RecipeBody, happenedAt: string) => Promise<StatusAnswer>;
  }

  async function prepare(kitchen: Kitchen): Promise<Dated> {
    const { stock } = kitchen;
    const [oil, sauce, user] = await Promise.all([kitchen.goods('l'), kitchen.preparation(), stock.user()]);
    const warehouse = stock.newWarehouse();
    const longAgo = { happenedAt: '2019-01-01T00:00:00.000Z' };
    await stock.record('goods_receipt', documentOf(warehouse, [documentLine(oil, '1000', '100')], longAgo));
    return {
      warehouse,
      sauce,
      recipe: (litres, validFrom) => kitchen.recipe(sauce, '1', [take(oil, String(litres))], { validFrom }),
      cookAt: (recipe, happenedAt) => kitchen.api.sendCooking(cookingOf(warehouse, recipe, '1', { happenedAt }), user),
    };
  }

  test('the last second before the day still has the earlier recipe, and midnight in the venue has the new one', async ({ kitchen }) => {
    const { recipe, cookAt } = await prepare(kitchen);
    const day = dayAfter(await kitchen.api.today(), -10);
    const first = await recipe(1, dayAfter(day, -5));
    const second = await recipe(2, day);

    const lastSecond = atVenue(dayAfter(day, -1), '23:59:59.999');
    const midnight = atVenue(day, '00:00:00');
    expect(said(await cookAt(second, lastSecond)), 'the new one is not in force yet').toEqual(CHANGED);
    expect(said(await cookAt(first, midnight)), 'the old one is not in force any more').toEqual(CHANGED);
    const before = await cookAt(first, lastSecond);
    expect(before.status, answerText(before)).toBe(CREATED);
    expect(costOf(before)).toBe('100');
    const after = await cookAt(second, midnight);
    expect(after.status, answerText(after)).toBe(CREATED);
    expect(costOf(after)).toBe('200');
    // For some hours it is still the day before in UTC, and even longer in New York, where the server believes to be.
    expect((await cookAt(second, atVenue(day, '02:59:59'))).status).toBe(CREATED);
    expect((await cookAt(second, atVenue(day, '07:59:59'))).status).toBe(CREATED);
    expect((await cookAt(first, atVenue(dayAfter(day, -5), '00:00:00'))).status).toBe(CREATED);
  });

  test('before the first recipe there is none, and one of the future does not count yet', async ({ kitchen }) => {
    const { recipe, cookAt, sauce } = await prepare(kitchen);
    const today = await kitchen.api.today();
    const future = await recipe(3, dayAfter(today, 2));
    expect(said(await cookAt(future, minutesAgo(1)))).toEqual(NO_RECIPE);

    const past = await recipe(1, dayAfter(today, -3));
    expect(said(await cookAt(past, atVenue(dayAfter(today, -4), '23:59:59')))).toEqual(NO_RECIPE);
    expect(said(await cookAt(future, minutesAgo(1)))).toEqual(CHANGED);
    expect((await cookAt(past, minutesAgo(1))).status).toBe(CREATED);
    expect(datesOf(await recipesOf(kitchen, sauce)), 'the newest first').toEqual([future, past].map(({ validFrom }) => validFrom));
  });

  test('of two recipes with the same date the one recorded later counts, whatever was recorded between them', async ({ kitchen }) => {
    const { recipe, cookAt, sauce } = await prepare(kitchen);
    const day = dayAfter(await kitchen.api.today(), -10);
    const first = await recipe(1, day);
    const earlier = await recipe(5, dayAfter(day, -3));
    const second = await recipe(2, day);
    // It is recorded last, but it is about days that are over.
    const last = await recipe(6, dayAfter(day, -2));

    const ids = (await recipesOf(kitchen, sauce)).map(({ id }) => id);
    expect(ids).toEqual([second.id, first.id, last.id, earlier.id]);
    expect(said(await cookAt(first, atVenue(day, '12:00:00')))).toEqual(CHANGED);
    const answer = await cookAt(second, atVenue(day, '12:00:00'));
    expect(answer.status, answerText(answer)).toBe(CREATED);
    expect(costOf(answer)).toBe('200');
    expect((await cookAt(last, atVenue(dayAfter(day, -1), '12:00:00'))).status).toBe(CREATED);
    expect((await cookAt(earlier, atVenue(dayAfter(day, -3), '12:00:00'))).status).toBe(CREATED);
  });

  test('what is cooked keeps its ingredients when a recipe is added for that very day', async ({ kitchen, stock }) => {
    const { recipe, cookAt, sauce, warehouse } = await prepare(kitchen);
    const day = dayAfter(await kitchen.api.today(), -10);
    const first = await recipe(1, dayAfter(day, -5));
    const cooked = await cookAt(first, atVenue(day, '12:00:00'));
    const before = await stock.api.stock(warehouse);
    const id = String(mappingOf(cooked.body)['id']);
    const document = await kitchen.api.document(id);

    const changed = await recipe(7, dayAfter(day, -1));
    expect(await stock.api.stock(warehouse)).toEqual(before);
    expect(await kitchen.api.document(id)).toEqual(document);
    await kitchen.recalculate();
    expect(await stock.api.stock(warehouse), 'also after everything is calculated anew').toEqual(before);

    // Something that happened before makes the server calculate the cooking again: still one litre and not seven.
    const oil = document.lines[0]?.name ?? '';
    const more = documentOf(warehouse, [documentLine(await stock.item(oil), '1000', '300')], { happenedAt: '2019-06-01T00:00:00.000Z' });
    await stock.record('goods_receipt', more);
    const rows = await kitchen.rows(warehouse);
    expect(rows.get(sauce.id)).toMatchObject({ quantity: '1', cost: '200' });
    const next = await cookAt(changed, atVenue(day, '13:00:00'));
    expect(costOf(next), 'the next one takes seven').toBe('1400');
  });
});

test.describe('no preparation contains itself', () => {
  const DAY = '2026-03-10';

  async function threePreparations(kitchen: Kitchen) {
    const [oil, one, two, three] = await Promise.all([kitchen.goods(), kitchen.preparation(), kitchen.preparation(), kitchen.preparation()]);
    const user = await kitchen.stock.user();
    /** A recipe that takes the other preparations and oil. */
    const send = async (made: Named, others: readonly Named[], validFrom: string) =>
      said(await kitchen.api.sendRecipe(recipeOf(made, '1', [take(oil, '1'), ...others.map((other) => take(other, '1'))], { validFrom }), user));
    return { one, two, three, send };
  }

  test('neither directly nor through others', async ({ kitchen }) => {
    const { one, two, three, send } = await threePreparations(kitchen);
    await kitchen.expectNoTrace(async () => {
      expect(await send(one, [one], DAY), 'itself').toEqual(CIRCLE);
    });
    expect(await send(one, [two], DAY)).toMatchObject({ status: CREATED });
    expect(await send(two, [three], DAY)).toMatchObject({ status: CREATED });
    await kitchen.expectNoTrace(async () => {
      expect(await send(two, [one], DAY), 'through one other').toEqual(CIRCLE);
      expect(await send(three, [one], DAY), 'through two others').toEqual(CIRCLE);
      expect(await send(three, [two], DAY)).toEqual(CIRCLE);
    });
    // The same one by two ways is not a circle.
    expect(await send(one, [two, three], DAY)).toMatchObject({ status: CREATED });
    expect(await send(three, [], DAY)).toMatchObject({ status: CREATED });
  });

  test('on no day, also on one that is still to come', async ({ kitchen }) => {
    const { one, two, send } = await threePreparations(kitchen);
    expect(await send(one, [two], '2099-05-10')).toMatchObject({ status: CREATED });
    await kitchen.expectNoTrace(async () => {
      expect(await send(two, [one], '2099-05-20'), 'a circle from the 20th on').toEqual(CIRCLE);
      expect(await send(two, [one], '2099-05-10'), 'from the same day on').toEqual(CIRCLE);
      expect(await send(two, [one], '2020-01-01'), 'from the 10th on, much later than its own date').toEqual(CIRCLE);
    });
  });

  test('recipes that are never in force on the same day do not make a circle', async ({ kitchen }) => {
    const { one, two, send } = await threePreparations(kitchen);
    // The first one uses the second one from the 10th to the 19th.
    expect(await send(one, [two], '2026-03-10')).toMatchObject({ status: CREATED });
    expect(await send(one, [], '2026-03-20')).toMatchObject({ status: CREATED });
    expect(await send(two, [one], '2026-03-20'), 'after that').toMatchObject({ status: CREATED });
    expect(await send(two, [one], '2026-03-19'), 'on the last day of it').toEqual(CIRCLE);
    expect(await send(two, [one], '2026-03-01'), 'the other one would last until the 19th').toEqual(CIRCLE);
    expect(await send(two, [], '2026-03-10')).toMatchObject({ status: CREATED });
    expect(await send(two, [one], '2026-03-01'), 'and now only until the 9th').toMatchObject({ status: CREATED });
    expect(await send(one, [two], '2026-03-05'), 'which leaves no room before the 10th').toEqual(CIRCLE);
    expect(await send(one, [two], '2026-03-25'), 'and none after the 20th').toEqual(CIRCLE);
  });

  test('a recipe that has been replaced on its own day does not count', async ({ kitchen }) => {
    const { one, two, send } = await threePreparations(kitchen);
    expect(await send(one, [two], DAY)).toMatchObject({ status: CREATED });
    expect(await send(two, [one], DAY)).toEqual(CIRCLE);
    expect(await send(one, [], DAY)).toMatchObject({ status: CREATED });
    expect(await send(two, [one], DAY)).toMatchObject({ status: CREATED });
    expect(await send(one, [two], DAY), 'now the other half is there').toEqual(CIRCLE);
  });

  test('two people make one half of a circle each at the same moment: one of them is refused', async ({ kitchen, stock }) => {
    const oil = await kitchen.goods();
    const [anna, petr] = await Promise.all([stock.user(ANNA), stock.user(PETR)]);
    // Several times: a race does not always happen.
    for (let round = 1; round <= 5; round += 1) {
      const [one, two] = await Promise.all([kitchen.preparation(), kitchen.preparation()]);
      const answers = await Promise.all([
        kitchen.api.sendRecipe(recipeOf(one, '1', [take(oil, '1'), take(two, '1')]), anna),
        kitchen.api.sendRecipe(recipeOf(two, '1', [take(oil, '1'), take(one, '1')]), petr),
      ]);

      expect(answers.map(({ status }) => status).toSorted((first, second) => first - second), `round ${round}`).toEqual([CREATED, 409]);
      expect(answers.find(({ status }) => status === 409)?.body).toEqual({ error: 'recipe_in_circle' });
      const kept = await Promise.all([one, two].map((preparation) => recipesOf(kitchen, preparation)));
      expect(kept.flat(), 'only one half is there').toHaveLength(1);
    }
  });
});

test('wrong recipes are refused, and the nearest right ones are recorded', async ({ kitchen, stock }) => {
  const [oil, sauce, user] = await Promise.all([kitchen.goods(), kitchen.preparation(), stock.user()]);
  const many = await kitchen.manyGoods(MOST_INGREDIENTS + 1);
  const good = recipeOf(sauce, '2', [take(oil, '1.2')]);
  const taking = (quantity: unknown) => ({ ...good, ingredients: [{ stockItemId: oil.id, quantity }] });
  const unknown = { id: randomUUID(), name: 'unknown' };

  const wrong: Record<string, unknown> = {
    'nothing comes out': { ...good, output: '0' },
    'less than nothing comes out': { ...good, output: '-1' },
    'four decimal places of the output': { ...good, output: '2.0005' },
    'a million comes out': { ...good, output: '1000000' },
    'an output that is not a text': { ...good, output: 2 },
    'no output': { ...good, output: undefined },
    'nothing is taken': taking('0'),
    'nothing is taken, with zeros': taking('0.000'),
    'less than nothing is taken': taking('-0.1'),
    'four decimal places': taking('1.2005'),
    'a million is taken': taking('1000000'),
    'a comma': taking('1,2'),
    'no quantity': taking(undefined),
    'no ingredients': { ...good, ingredients: [] },
    'too many ingredients': { ...good, ingredients: many.map((item) => take(item, '1')) },
    'one ingredient twice': { ...good, ingredients: [take(oil, '1'), take(oil, '2')] },
    'a day that does not exist': { ...good, validFrom: '2026-02-30' },
    'a moment and not a day': { ...good, validFrom: '2026-01-01T00:00:00Z' },
    'no day': { ...good, validFrom: undefined },
    'an id that is not a UUID': { ...good, id: '1' },
    'goods that are made of something': { ...good, preparationId: oil.id, ingredients: [take(sauce, '1')] },
    'no recipe at all': [],
  };
  await kitchen.expectNoTrace(async () => {
    for (const [what, body] of Object.entries(wrong)) {
      expect.soft(said(await kitchen.api.sendRecipe(body, user)), what).toEqual(WRONG);
    }
    expect.soft(said(await kitchen.api.sendRecipe({ ...good, preparationId: unknown.id }, user))).toEqual(NOT_FOUND);
    const withUnknown = { ...good, ingredients: [take(oil, '1'), take(unknown, '1')] };
    expect.soft(said(await kitchen.api.sendRecipe(withUnknown, user)), 'an unknown ingredient').toEqual(NOT_FOUND);
    expect.soft(said(await kitchen.api.sendRecipe(good, undefined)), 'nobody says who').toEqual(refusal(401, 'user_unknown'));
    expect.soft(said(await kitchen.api.sendRecipe(good, unknown)), 'nobody knows them').toEqual(refusal(401, 'user_unknown'));
  });
  expect(await recipesOf(kitchen, sauce)).toEqual([]);

  const right: Record<string, RecipeBody> = {
    'the id of all the refused ones': good,
    'the smallest numbers': recipeOf(sauce, '0.001', [take(oil, '0.001')]),
    'the largest numbers': recipeOf(sauce, '999999.999', [take(oil, '999999.999')]),
    'fifty ingredients': recipeOf(sauce, '1', many.slice(1).map((item) => take(item, '1'))),
    'a leap day': recipeOf(sauce, '1', [take(oil, '1')], { validFrom: '2024-02-29' }),
    'a day of the next century': recipeOf(sauce, '1', [take(oil, '1')], { validFrom: '2101-01-01' }),
  };
  for (const [what, body] of Object.entries(right)) {
    const answer = await kitchen.api.sendRecipe(body, user);
    expect.soft(answer.status, `${what}: ${answerText(answer)}`).toBe(CREATED);
  }
  const shown = await recipesOf(kitchen, sauce);
  expect(shown).toHaveLength(Object.keys(right).length);
  expect(shown.find(({ ingredients }) => ingredients.length > 1)?.ingredients).toHaveLength(MOST_INGREDIENTS);
});

test.describe('the same recipe sent again', () => {
  test('is recorded once, also after a newer one and written in another way', async ({ kitchen, stock }) => {
    const [oil, sauce, user] = await Promise.all([kitchen.goods(), kitchen.preparation(), stock.user()]);
    const recipe = recipeOf(sauce, '2', [take(oil, '1.2')]);
    expect((await kitchen.api.sendRecipe(recipe, user)).status).toBe(CREATED);
    await kitchen.recipe(sauce, '3', [take(oil, '1')]);

    const respelled = { ...recipe, output: '2.000', ingredients: [take(oil, '1.20')] };
    await kitchen.expectNoTrace(async () => {
      for (const body of [recipe, respelled, Object.fromEntries(Object.entries(recipe).toReversed())]) {
        expect(said(await kitchen.api.sendRecipe(body, user))).toEqual({ status: REPEATED, body: { id: recipe.id } });
      }
    });
    const shown = await recipesOf(kitchen, sauce);
    expect(shown.map(({ output }) => output), 'the repetition has not become the newest one').toEqual(['3', '2']);
  });

  test('five times at the same moment is recorded by exactly one of them', async ({ kitchen, stock }) => {
    const [oil, user] = await Promise.all([kitchen.goods(), stock.user()]);
    for (let round = 1; round <= 3; round += 1) {
      const sauce = await kitchen.preparation();
      const recipe = recipeOf(sauce, '2', [take(oil, '1.2')]);
      const answers = await Promise.all(Array.from({ length: 5 }, () => kitchen.api.sendRecipe(recipe, user)));

      const statuses = answers.map(({ status }) => status).toSorted((one, other) => one - other);
      expect(statuses).toEqual([REPEATED, REPEATED, REPEATED, REPEATED, CREATED]);
      expect(await recipesOf(kitchen, sauce)).toHaveLength(1);
      const entries = (await kitchen.api.recipeEntries()).filter(({ preparation }) => mappingOf(preparation)['name'] === sauce.name);
      expect(entries).toHaveLength(1);
    }
  });

  test('with another content or from another person is refused', async ({ kitchen, stock }) => {
    const [oil, garlic, sauce, other] = await Promise.all([kitchen.goods(), kitchen.goods(), kitchen.preparation(), kitchen.preparation()]);
    const [anna, olga] = await Promise.all([stock.user(ANNA), stock.user(OLGA)]);
    const recipe = recipeOf(sauce, '2', [take(oil, '1.2')]);
    await kitchen.record(recipe, anna);

    const differences: Record<string, RecipeBody> = {
      output: { ...recipe, output: '2.001' },
      quantity: { ...recipe, ingredients: [take(oil, '1.201')] },
      ingredient: { ...recipe, ingredients: [take(garlic, '1.2')] },
      'one ingredient more': { ...recipe, ingredients: [...recipe.ingredients, take(garlic, '1')] },
      day: { ...recipe, validFrom: '2020-01-02' },
      preparation: { ...recipe, preparationId: other.id },
    };
    const DIFFERENT = refusal(409, 'recorded_differently');
    await kitchen.expectNoTrace(async () => {
      for (const [what, body] of Object.entries(differences)) {
        expect.soft(said(await kitchen.api.sendRecipe(body, anna)), what).toEqual(DIFFERENT);
      }
      expect.soft(said(await kitchen.api.sendRecipe(recipe, olga)), 'another person').toEqual(DIFFERENT);
    });
    expect(await recipesOf(kitchen, sauce)).toMatchObject([{ output: '2', userName: ANNA }]);
  });
});

test('recipes are only added: an earlier one is never changed', async ({ kitchen, stock }) => {
  const [oil, sauce] = await Promise.all([kitchen.goods(), kitchen.preparation()]);
  await kitchen.recipe(sauce, '2', [take(oil, '1.2')], { validFrom: '2026-01-01' });
  const [first] = await recipesOf(kitchen, sauce);
  const tables = await kitchen.tablesAddedTo(async () => {
    await kitchen.recipe(sauce, '3', [take(oil, '1.5')], { validFrom: '2026-01-01' });
  });

  expect(tables.size, 'the recipe and the audit log at least').toBeGreaterThanOrEqual(2);
  for (const [table, before] of tables) expect(readRows(stock.container, table), table).toEqual(expect.arrayContaining([...before]));
  expect((await recipesOf(kitchen, sauce)).at(-1)).toEqual(first);
  expect((await kitchen.preparationNamed(SAUCE)).recipes, 'the recipe of group M has nothing to do with it').toHaveLength(1);
});
