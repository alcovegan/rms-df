import { randomUUID } from 'node:crypto';

import { changedTables, countRows, query } from '../../support/database.js';
import {
  contentOf,
  type CookingBody,
  cookingOf,
  correctionOf,
  costOf,
  dayAfter,
  type RecipeBody,
  recipeOf,
  shortagesOf,
  take,
} from '../../support/kitchen-api.js';
import { answerText, expect, type Kitchen, Ledger, test } from '../../support/kitchen-system.js';
import type { StatusAnswer } from '../../support/status-api.js';
import { documentLine, documentOf, itemsOf, minutesAgo, type Named, type StockItem } from '../../support/stock-api.js';
import { ANNA, PETR } from '../../support/stock-system.js';

/** What a cooking needs before it is recorded, and that it is recorded exactly once. */
test.describe.configure({ mode: 'default', timeout: 90_000 });

const CREATED = 201;
const REPEATED = 200;
const CONFLICT = 409;

function said({ status, body }: StatusAnswer): { status: number; body: unknown } {
  return { status, body };
}
function refusal(status: number, error: string): { status: number; body: unknown } {
  return { status, body: { error } };
}
const WRONG = refusal(400, 'invalid_request');
const DIFFERENT = refusal(CONFLICT, 'recorded_differently');
const TOO_EARLY = refusal(CONFLICT, 'before_first_stocktake');

function sorted(numbers: readonly number[]): number[] {
  return numbers.toSorted((one, other) => one - other);
}

interface Prepared {
  readonly warehouse: Named;
  readonly oil: StockItem;
  readonly eggs: StockItem;
  readonly sauce: StockItem;
  /** 1.2 l of oil and 10 eggs make 2 kg. */
  readonly recipe: RecipeBody;
}

/** 5 l of oil at 250 and 30 eggs at 12, half an hour ago. */
async function prepare(kitchen: Kitchen): Promise<Prepared> {
  const { stock } = kitchen;
  const [oil, eggs, sauce] = await Promise.all([kitchen.goods('l'), kitchen.goods('piece'), kitchen.preparation()]);
  const recipe = await kitchen.recipe(sauce, '2', [take(oil, '1.2'), take(eggs, '10')]);
  const warehouse = stock.newWarehouse();
  const lines = [documentLine(oil, '5', '250'), documentLine(eggs, '30', '12')];
  await stock.record('goods_receipt', documentOf(warehouse, lines, { happenedAt: minutesAgo(30) }));
  return { warehouse, oil, eggs, sauce, recipe };
}

test.describe('not enough', () => {
  test('says what is lacking, how much is needed and how much is there, and records nothing', async ({ kitchen, stock }) => {
    const { warehouse, oil, eggs, sauce, recipe } = await prepare(kitchen);
    const garlic = await kitchen.goods();
    const user = await stock.user();
    const before = await stock.api.stock(warehouse);

    await kitchen.expectNoTrace(async () => {
      // 8.4 kg take 5.04 l and 42 eggs.
      const both = await kitchen.api.sendCooking(cookingOf(warehouse, recipe, '8.4'), user);
      expect(both.status, answerText(both)).toBe(CONFLICT);
      expect(both.body).toMatchObject({ error: 'not_enough' });
      expect(shortagesOf(both)).toEqual([
        { stockItemId: oil.id, name: oil.name, unit: 'l', needed: '5.04', available: '5' },
        { stockItemId: eggs.id, name: eggs.name, unit: 'piece', needed: '42', available: '30' },
      ].toSorted((one, other) => (one.name < other.name ? -1 : 1)));
      // 6.002 kg take 3.6012 l, and there are enough of those, but 30.01 eggs.
      const one = await kitchen.api.sendCooking(cookingOf(warehouse, recipe, '6.002'), user);
      expect(shortagesOf(one)).toEqual([{ stockItemId: eggs.id, name: eggs.name, unit: 'piece', needed: '30.01', available: '30' }]);
    });
    expect(await stock.api.stock(warehouse)).toEqual(before);

    // The last egg may be used, and something that has never been there is lacking too.
    const all = await kitchen.cook(warehouse, recipe, '6');
    expect(costOf(all)).toBe('1260');
    const withGarlic = await kitchen.recipe(sauce, '1', [take(oil, '0.1'), take(garlic, '0.5')]);
    const third = await kitchen.api.sendCooking(cookingOf(warehouse, withGarlic, '1'), user);
    expect(shortagesOf(third)).toEqual([{ stockItemId: garlic.id, name: garlic.name, unit: 'kg', needed: '0.5', available: '0' }]);
  });

  test('of a preparation is told like that of goods, and what has just been made can be used at once', async ({ kitchen, stock }) => {
    const { warehouse, sauce, recipe } = await prepare(kitchen);
    const dressing = await kitchen.preparation();
    const outer = await kitchen.recipe(dressing, '1', [take(sauce, '2')]);
    const user = await stock.user();
    const happenedAt = minutesAgo(5);

    const early = await kitchen.api.sendCooking(cookingOf(warehouse, outer, '1', { happenedAt }), user);
    expect(shortagesOf(early)).toEqual([{ stockItemId: sauce.id, name: sauce.name, unit: 'kg', needed: '2', available: '0' }]);
    await kitchen.cook(warehouse, recipe, '2', { happenedAt });
    const answer = await kitchen.cook(warehouse, outer, '1', { happenedAt });
    expect(costOf(answer)).toBe('420');
  });

  test('at that moment, although more has come later', async ({ kitchen, stock }) => {
    const { warehouse, oil, recipe } = await prepare(kitchen);
    const user = await stock.user();
    await stock.record('goods_receipt', documentOf(warehouse, [documentLine(oil, '100', '250')], { happenedAt: minutesAgo(5) }));

    await kitchen.expectNoTrace(async () => {
      const answer = await kitchen.api.sendCooking(cookingOf(warehouse, recipe, '9', { happenedAt: minutesAgo(10) }), user);
      expect(answer.body).toMatchObject({ error: 'not_enough' });
      expect(shortagesOf(answer).find(({ stockItemId }) => stockItemId === oil.id)).toMatchObject({ needed: '5.4', available: '5' });
    });
  });

  test('at a later moment: a late cooking may not take what another one has used since', async ({ kitchen, stock }) => {
    const [oil, sauce, other, user] = await Promise.all([kitchen.goods(), kitchen.preparation(), kitchen.preparation(), stock.user()]);
    const recipe = await kitchen.recipe(sauce, '1', [take(oil, '1')]);
    const second = await kitchen.recipe(other, '1', [take(oil, '1')]);
    const ledger = new Ledger(kitchen);
    await ledger.receive([[oil, '10', '100']], 30);
    await ledger.cook(recipe, '7', 10);
    await ledger.receive([[oil, '20', '130']], 5);

    // 10 were there 20 minutes ago and 23 are there now, but in between there were only 3.
    const late = (quantity: string) => cookingOf(ledger.warehouse, second, quantity, { happenedAt: minutesAgo(20) });
    await kitchen.expectNoTrace(async () => {
      const answer = await kitchen.api.sendCooking(late('3.001'), user);
      expect(answer.body, answerText(answer)).toMatchObject({ error: 'not_enough' });
      expect(shortagesOf(answer)).toEqual([{ stockItemId: oil.id, name: oil.name, unit: 'kg', needed: '3.001', available: '3' }]);
    });
    await ledger.check('after the refusal');
    await ledger.cook(second, '3', 20);
    await ledger.check('with the late cooking');
  });

  test('a late cooking of an ingredient that is used up later through another preparation', async ({ kitchen, stock }) => {
    const [oil, inner, outer, user] = await Promise.all([kitchen.goods(), kitchen.preparation(), kitchen.preparation(), stock.user()]);
    const innerRecipe = await kitchen.recipe(inner, '1', [take(oil, '1')]);
    const outerRecipe = await kitchen.recipe(outer, '1', [take(inner, '1')]);
    const ledger = new Ledger(kitchen);
    await ledger.receive([[oil, '5', '100']], 30);
    await ledger.cook(innerRecipe, '5', 20);
    await ledger.cook(outerRecipe, '4', 10);

    await kitchen.expectNoTrace(async () => {
      const answer = await kitchen.api.sendCooking(cookingOf(ledger.warehouse, outerRecipe, '2', { happenedAt: minutesAgo(15) }), user);
      expect(shortagesOf(answer)).toEqual([{ stockItemId: inner.id, name: inner.name, unit: 'kg', needed: '2', available: '1' }]);
    });
    await ledger.cook(outerRecipe, '1', 15);
    await ledger.check('one was left');
  });
});

test('the recipe that the person has seen has to be the one in force', async ({ kitchen, stock }) => {
  const { warehouse, oil, sauce, recipe } = await prepare(kitchen);
  const bare = await kitchen.preparation();
  const [user, today] = await Promise.all([stock.user(), kitchen.api.today()]);
  const newer = await kitchen.recipe(sauce, '2', [take(oil, '1')], { validFrom: dayAfter(today, -2) });
  const ofAnother = await kitchen.recipe(await kitchen.preparation(), '2', [take(oil, '1')]);
  const good = cookingOf(warehouse, newer, '2');

  await kitchen.expectNoTrace(async () => {
    for (const [what, recipeId] of [['the earlier one', recipe.id], ['of another preparation', ofAnother.id], ['unknown', randomUUID()]] as const) {
      const answer = await kitchen.api.sendCooking({ ...good, recipeId }, user);
      expect.soft(said(answer), what).toEqual(refusal(CONFLICT, 'recipe_changed'));
    }
    const without = await kitchen.api.sendCooking({ ...good, preparationId: bare.id }, user);
    expect(said(without)).toEqual(refusal(CONFLICT, 'no_recipe'));
  });

  // The id of the refused ones is still free.
  const answer = await kitchen.api.sendCooking(good, user);
  expect(answer.status, answerText(answer)).toBe(CREATED);
  expect(costOf(answer)).toBe('250');
});

test('wrong cookings are refused, and the nearest right ones are recorded', async ({ kitchen, stock }) => {
  const { warehouse, oil, recipe } = await prepare(kitchen);
  const user = await stock.user();
  const good = cookingOf(warehouse, recipe, '1');
  const unknown = { id: randomUUID() };

  const wrong: Record<string, unknown> = {
    'nothing has come out': { ...good, quantity: '0' },
    'less than nothing': { ...good, quantity: '-1' },
    'four decimal places': { ...good, quantity: '1.0005' },
    'a million': { ...good, quantity: '1000000' },
    'a comma': { ...good, quantity: '1,5' },
    'a number of JSON': { ...good, quantity: 1 },
    'no quantity': { ...good, quantity: undefined },
    'an id that is not a UUID': { ...good, id: '1' },
    'no recipe': { ...good, recipeId: undefined },
    'a moment ten minutes ahead': { ...good, happenedAt: minutesAgo(-10) },
    'long before RMS': { ...good, happenedAt: '1999-12-31T00:00:00Z' },
    'no moment': { ...good, happenedAt: undefined },
    'goods instead of a preparation': { ...good, preparationId: oil.id },
    'nothing at all': [],
  };
  await kitchen.expectNoTrace(async () => {
    for (const [what, body] of Object.entries(wrong)) {
      expect.soft(said(await kitchen.api.sendCooking(body, user)), what).toEqual(WRONG);
    }
    expect.soft(said(await kitchen.api.sendCooking({ ...good, warehouseId: unknown.id }, user))).toEqual(refusal(404, 'not_found'));
    expect.soft(said(await kitchen.api.sendCooking({ ...good, preparationId: unknown.id }, user))).toEqual(refusal(404, 'not_found'));
    for (const nobody of [undefined, unknown]) {
      expect.soft(said(await kitchen.api.sendCooking(good, nobody))).toEqual(refusal(401, 'user_unknown'));
    }
  });

  const right: Record<string, CookingBody> = {
    'the id of all the refused ones': good,
    'a gram': cookingOf(warehouse, recipe, '0.001'),
    'a clock that is three minutes fast': cookingOf(warehouse, recipe, '1', { happenedAt: minutesAgo(-3) }),
  };
  for (const [what, body] of Object.entries(right)) {
    const answer = await kitchen.api.sendCooking(body, user);
    expect.soft(answer.status, `${what}: ${answerText(answer)}`).toBe(CREATED);
  }
});

test('opening balances: no cooking before them, and none after a cooking', async ({ kitchen, stock }) => {
  const [oil, eggs, sauce, user] = await Promise.all([kitchen.goods(), kitchen.goods(), kitchen.preparation(), stock.user()]);
  const recipe = await kitchen.recipe(sauce, '1', [take(oil, '1'), take(eggs, '1')]);
  const [warehouse, other] = [stock.newWarehouse(), stock.newWarehouse()];
  await stock.record('goods_receipt', documentOf(warehouse, [documentLine(oil, '5', '100')], { happenedAt: minutesAgo(50) }));
  await stock.record('stocktake', documentOf(warehouse, [documentLine(eggs, '5', '10')], { happenedAt: minutesAgo(30) }));

  await kitchen.expectNoTrace(async () => {
    const answer = await kitchen.api.sendCooking(cookingOf(warehouse, recipe, '1', { happenedAt: minutesAgo(40) }), user);
    expect(said(answer), 'an ingredient has been counted later').toEqual(TOO_EARLY);
  });
  await kitchen.cook(warehouse, recipe, '1', { happenedAt: minutesAgo(20) });
  await kitchen.expectNoTrace(async () => {
    const openings = { 'the preparation has been made': sauce, 'the ingredient has been used': oil };
    for (const [what, item] of Object.entries(openings)) {
      const opening = documentOf(warehouse, [documentLine(item, '1', '100')], { happenedAt: minutesAgo(1) });
      expect(said(await stock.api.send('stocktake', opening, user)), what).toEqual(refusal(CONFLICT, 'not_first_stocktake'));
    }
  });

  // There the sauce itself is counted, after the goods have come.
  const lines = [documentLine(oil, '5', '100'), documentLine(eggs, '5', '10')];
  await stock.record('goods_receipt', documentOf(other, lines, { happenedAt: minutesAgo(50) }));
  await stock.record('stocktake', documentOf(other, [documentLine(sauce, '2', '100')], { happenedAt: minutesAgo(30) }));
  await kitchen.expectNoTrace(async () => {
    const answer = await kitchen.api.sendCooking(cookingOf(other, recipe, '1', { happenedAt: minutesAgo(40) }), user);
    expect(said(answer), 'the sauce has been counted later').toEqual(TOO_EARLY);
  });
  await kitchen.cook(other, recipe, '1', { happenedAt: minutesAgo(30) });
  expect((await kitchen.rows(other)).get(sauce.id)).toMatchObject({ quantity: '3', cost: '310' });
});

test.describe('at the same moment the order of recording decides', () => {
  test('a cooking after a receipt can use it and has its price, a receipt after a cooking changes nothing in it', async ({ kitchen, stock }) => {
    const [oil, sauce, user] = await Promise.all([kitchen.goods(), kitchen.preparation(), stock.user()]);
    const recipe = await kitchen.recipe(sauce, '1', [take(oil, '1')]);
    const warehouse = stock.newWarehouse();
    const happenedAt = minutesAgo(10);
    const receipt = (price: string) => documentOf(warehouse, [documentLine(oil, '1', price)], { happenedAt });

    const early = await kitchen.api.sendCooking(cookingOf(warehouse, recipe, '1', { happenedAt }), user);
    expect(early.body).toMatchObject({ error: 'not_enough' });
    await stock.record('goods_receipt', receipt('100'));
    await stock.record('goods_receipt', receipt('200'));
    expect(costOf(await kitchen.cook(warehouse, recipe, '1', { happenedAt }))).toBe('150');
    await stock.record('goods_receipt', receipt('900'));

    const rows = await kitchen.rows(warehouse);
    expect(rows.get(sauce.id)).toMatchObject({ quantity: '1', cost: '150' });
    expect(rows.get(oil.id)).toMatchObject({ quantity: '2', cost: '1050' });
    await kitchen.recalculate();
    expect(await kitchen.rows(warehouse)).toEqual(rows);
  });
});

test.describe('exactly once', () => {
  test('a cooking that is sent three times counts once and gets the first answer, whatever has happened since', async ({ kitchen, stock }) => {
    const { warehouse, oil, sauce, recipe } = await prepare(kitchen);
    const user = await stock.user();
    const body = cookingOf(warehouse, recipe, '2');
    const first = await kitchen.api.sendCooking(body, user);
    expect(first.status, answerText(first)).toBe(CREATED);
    expect(contentOf(first)).toMatchObject({ id: body.id, cost: '420' });

    // The goods become dearer, the recipe changes, and the eggs are used up.
    const late = documentOf(warehouse, [documentLine(oil, '5', '350')], { happenedAt: minutesAgo(20) });
    await stock.record('goods_receipt', late);
    await kitchen.cook(warehouse, recipe, '4');
    await kitchen.recipe(sauce, '1', [take(oil, '1')]);
    const now = await stock.api.stock(warehouse);

    const respelled = { ...body, quantity: '2.00', happenedAt: body.happenedAt.replace(/Z$/, '000Z') };
    await kitchen.expectNoTrace(async () => {
      for (const again of [body, respelled, Object.fromEntries(Object.entries(body).toReversed())]) {
        const answer = await kitchen.api.sendCooking(again, user);
        expect(answer.status, answerText(answer)).toBe(REPEATED);
        expect(contentOf(answer)).toEqual(contentOf(first));
      }
    });
    expect(await stock.api.stock(warehouse)).toEqual(now);
    const entries = (await stock.api.auditLog()).filter(({ documentId }) => documentId === body.id);
    expect(entries).toHaveLength(1);
  });

  test('six times at the same moment is recorded by exactly one of them', async ({ kitchen, stock }) => {
    const user = await stock.user();
    for (let round = 1; round <= 3; round += 1) {
      const { warehouse, oil, sauce, recipe } = await prepare(kitchen);
      const body = cookingOf(warehouse, recipe, '2');
      const answers = await Promise.all(Array.from({ length: 6 }, () => kitchen.api.sendCooking(body, user)));

      expect(sorted(answers.map(({ status }) => status))).toEqual([REPEATED, REPEATED, REPEATED, REPEATED, REPEATED, CREATED]);
      const [some] = answers;
      for (const answer of answers) expect(contentOf(answer)).toEqual(some && contentOf(some));
      const rows = await kitchen.rows(warehouse);
      expect(rows.get(sauce.id)).toMatchObject({ quantity: '2', cost: '420' });
      expect(rows.get(oil.id)).toMatchObject({ quantity: '3.8', cost: '950' });
    }
  });

  test('two cookings of the last goods at the same moment: one of them is told that there is not enough', async ({ kitchen, stock }) => {
    const [anna, petr] = await Promise.all([stock.user(ANNA), stock.user(PETR)]);
    for (let round = 1; round <= 3; round += 1) {
      const { warehouse, eggs, sauce, recipe } = await prepare(kitchen);
      // Each one takes 20 of 30 eggs.
      const answers = await Promise.all([anna, petr].map((user) => kitchen.api.sendCooking(cookingOf(warehouse, recipe, '4'), user)));

      expect(sorted(answers.map(({ status }) => status))).toEqual([CREATED, CONFLICT]);
      const refused = answers.find(({ status }) => status === CONFLICT);
      expect(refused?.body).toMatchObject({ error: 'not_enough' });
      expect(refused && shortagesOf(refused)).toMatchObject([{ stockItemId: eggs.id, needed: '20', available: '10' }]);
      expect((await kitchen.rows(warehouse)).get(sauce.id)).toMatchObject({ quantity: '4', cost: '840' });
    }
  });

  test('cookings and receipts at the same moment all count, and no money gets lost', async ({ kitchen, stock }) => {
    const { warehouse, oil, eggs, sauce, recipe } = await prepare(kitchen);
    const dressing = await kitchen.preparation();
    const outer = await kitchen.recipe(dressing, '1', [take(oil, '0.1'), take(sauce, '0.1')]);
    await kitchen.cook(warehouse, recipe, '1', { happenedAt: minutesAgo(20) });
    const user = await stock.user();

    // The items in turns: whoever takes them one by one gets stuck when two documents wait for each other.
    const answers = await Promise.all([
      ...[1, 2, 3, 4].map(() => kitchen.api.sendCooking(cookingOf(warehouse, recipe, '1'), user)),
      ...[1, 2, 3].map(() => kitchen.api.sendCooking(cookingOf(warehouse, outer, '1'), user)),
      ...[1, 2, 3].map(() =>
        stock.api.send('goods_receipt', documentOf(warehouse, [documentLine(eggs, '1', '13'), documentLine(oil, '1', '260')]), user),
      ),
    ]);

    expect(answers.map(({ status }) => status)).toEqual(answers.map(() => CREATED));
    const rows = await kitchen.rows(warehouse);
    // 5 + 3 - 5 x 0.6 - 3 x 0.1, 30 + 3 - 5 x 5, 5 - 3 x 0.1
    expect(rows.get(oil.id)?.quantity).toBe('4.7');
    expect(rows.get(eggs.id)?.quantity).toBe('8');
    expect(rows.get(sauce.id)?.quantity).toBe('4.7');
    expect(rows.get(dressing.id)?.quantity).toBe('3');
    const total = [...rows.values()].reduce((sum, { cost }) => sum + BigInt(toUnits(cost)), 0n);
    expect(total, '5 x 250 + 30 x 12 + 3 x (13 + 260)').toBe(BigInt(toUnits('2429')));
    await kitchen.recalculate();
    expect(await kitchen.rows(warehouse)).toEqual(rows);
  });

  test('the same id with another content, for another document or from another person is refused', async ({ kitchen, stock }) => {
    const { warehouse, oil, eggs, sauce, recipe } = await prepare(kitchen);
    const twin = await kitchen.preparation();
    const twinRecipe = await kitchen.recipe(twin, '2', [take(oil, '1.2'), take(eggs, '10')]);
    const [anna, petr] = await Promise.all([stock.user(ANNA), stock.user(PETR)]);
    const body = cookingOf(warehouse, recipe, '1');
    expect((await kitchen.api.sendCooking(body, anna)).status).toBe(CREATED);
    const receipt = documentOf(warehouse, [documentLine(oil, '1', '250')]);
    await stock.record('goods_receipt', receipt, anna);

    const differences: Record<string, unknown> = {
      quantity: { ...body, quantity: '1.001' },
      moment: { ...body, happenedAt: minutesAgo(5) },
      warehouse: { ...body, warehouseId: stock.newWarehouse().id },
      preparation: { ...body, preparationId: twin.id, recipeId: twinRecipe.id },
      recipe: { ...body, recipeId: twinRecipe.id },
      'the id of a receipt': { ...body, id: receipt.id },
    };
    await kitchen.expectNoTrace(async () => {
      for (const [what, other] of Object.entries(differences)) {
        expect.soft(said(await kitchen.api.sendCooking(other, anna)), what).toEqual(DIFFERENT);
      }
      expect.soft(said(await kitchen.api.sendCooking(body, petr)), 'another person').toEqual(DIFFERENT);
      const asReceipt = await stock.api.send('goods_receipt', { ...receipt, id: body.id }, anna);
      expect.soft(said(asReceipt), 'a receipt with the id of a cooking').toEqual(DIFFERENT);
    });
    expect((await kitchen.rows(warehouse)).get(sauce.id)).toMatchObject({ quantity: '1' });
  });
});

/** An amount as a whole number of its smallest parts, ten places. */
function toUnits(amount: string): string {
  const [whole = '', fraction = ''] = amount.split('.');
  return whole + fraction.padEnd(10, '0');
}

test('if the database refuses any part of a cooking, of a correction or of a recipe, nothing of it is kept', async ({ kitchen, stock }) => {
  test.setTimeout(150_000);
  const { container } = stock;
  const user = await stock.user();
  const { warehouse, oil, sauce, recipe } = await prepare(kitchen);
  const receipt = documentOf(warehouse, [documentLine(oil, '1', '300')], { happenedAt: minutesAgo(25) });
  await stock.record('goods_receipt', receipt);
  // Balances of all items are there already, so only what has been recorded adds rows.
  await kitchen.cook(warehouse, recipe, '1', { happenedAt: minutesAgo(20) });

  let price = 300;
  const actions: Record<string, () => () => Promise<StatusAnswer>> = {
    cooking: () => {
      const body = cookingOf(warehouse, recipe, '0.1');
      return () => kitchen.api.sendCooking(body, user);
    },
    correction: () => {
      price += 1;
      const [id, prices] = [randomUUID(), { 1: String(price) }];
      return async () => {
        const { version } = await kitchen.api.document(receipt.id);
        return kitchen.api.sendCorrection('goods_receipt', receipt.id, correctionOf(version, prices, id), user);
      };
    },
    recipe: () => {
      const body = recipeOf(sauce, '1', [take(oil, '1')], { validFrom: '2019-01-01' });
      return () => kitchen.api.sendRecipe(body, user);
    },
  };

  for (const [what, prepareAction] of Object.entries(actions)) {
    const rows = countRows(container);
    const example = await prepareAction()();
    expect(example.status, `${what}: ${answerText(example)}`).toBe(CREATED);
    const tables = new Set([...changedTables(rows, countRows(container)), ...(what === 'recipe' ? [] : ['rms.stock_balances'])]);
    expect(tables.size, `${what} writes itself and an entry of the log`).toBeGreaterThanOrEqual(2);
    for (const table of tables) {
      const send = prepareAction();
      const before = await stock.api.stock(warehouse);
      query(
        container,
        `create schema scenario_refusal; create function scenario_refusal.refuse() returns trigger language plpgsql as
         $$ begin raise exception 'the disk of the scenario is full' using errcode = '53100'; end $$;
         create trigger scenario_refusal before insert or update on ${table} for each row execute function scenario_refusal.refuse();`,
      );
      try {
        await kitchen.expectNoTrace(async () => {
          const { status } = await send();
          expect(status, `${table} takes nothing, so no ${what} is recorded`).toBeGreaterThanOrEqual(500);
        });
        expect(await stock.api.stock(warehouse), `${what} without ${table}`).toEqual(before);
      } finally {
        query(container, 'drop schema if exists scenario_refusal cascade');
      }
      const repaired = await send();
      expect(repaired.status, `${what} after ${table} is repaired: ${answerText(repaired)}`).toBe(CREATED);
    }
  }
  const items = itemsOf(await kitchen.cook(warehouse, recipe, '0.1'));
  expect(items).toHaveLength(3);
});
