import { compareExact, createRandom, randomQuantity } from '../../support/exact-stock.js';
import { averagesBefore, cookingOf, costOf, take } from '../../support/kitchen-api.js';
import { answerText, expect, type Kitchen, Ledger, test } from '../../support/kitchen-system.js';
import { documentLine, documentOf, itemsOf, minutesAgo, type Named, type StockItem } from '../../support/stock-api.js';

/**
 * A price that turns out to be another one, and a document that comes late, change everything that has been made since.
 * After every step the stored balances are the ones that follow from the documents alone.
 */
test.describe.configure({ mode: 'default', timeout: 120_000 });

interface Chain {
  readonly ledger: Ledger;
  readonly oil: StockItem;
  readonly garlic: StockItem;
  readonly garlicOil: StockItem;
  readonly dressing: StockItem;
  /** Nothing is made of it. */
  readonly salt: StockItem;
  readonly opening: string;
  readonly receipt: string;
}

/** The oil goes into the garlic oil, that goes into the dressing, and something of everything is left. */
async function prepareChain(kitchen: Kitchen): Promise<Chain> {
  const [oil, garlic, salt] = await Promise.all([kitchen.goods('l'), kitchen.goods(), kitchen.goods()]);
  const [garlicOil, dressing] = await Promise.all([kitchen.preparation('l'), kitchen.preparation()]);
  const inner = await kitchen.recipe(garlicOil, '1', [take(oil, '1'), take(garlic, '0.1')]);
  const outer = await kitchen.recipe(dressing, '1', [take(garlicOil, '0.5'), take(salt, '0.1')]);
  const ledger = new Ledger(kitchen);
  const opening = await ledger.open([[oil, '2', '240'], [garlic, '1', '400'], [salt, '1', '50']], 60);
  const receipt = await ledger.receive([[oil, '2', '260'], [oil, '4', '250']], 50);
  await ledger.cook(inner, '4', 40); // 4 l for 1000 and 0.4 kg for 160: 290 for a litre
  await ledger.cook(outer, '4', 30); // 2 l for 580 and 0.4 kg for 20: 150 for a kilogram
  return { ledger, oil, garlic, garlicOil, dressing, salt, opening, receipt };
}

async function expectAverages(kitchen: Kitchen, { ledger }: Chain, expected: readonly (readonly [Named, string])[]): Promise<void> {
  const rows = await kitchen.rows(ledger.warehouse);
  for (const [item, average] of expected) expect.soft(rows.get(item.id)?.averagePrice, item.name).toBe(average);
}

/** Nothing but the documents is needed, and there was nothing to repair. */
async function expectCalculatedAnew(kitchen: Kitchen, ledger: Ledger): Promise<void> {
  const before = await kitchen.rows(ledger.warehouse);
  await kitchen.recalculate();
  expect(await kitchen.rows(ledger.warehouse), 'the same as calculated from the documents').toEqual(before);
  await ledger.check('after everything is calculated anew');
}

test('a corrected price of a receipt goes through the sauce to what is made of the sauce', async ({ kitchen }) => {
  const chain = await prepareChain(kitchen);
  const { ledger, oil, garlic, garlicOil, dressing, salt, receipt } = chain;
  await ledger.check('before');
  await expectAverages(kitchen, chain, [[oil, '250'], [garlicOil, '290'], [dressing, '150']]);

  // The second line was 4 x 250 and becomes 4 x 270: 80 more for 8 l, 10 for each.
  const answer = await ledger.correct('goods_receipt', receipt, { 2: '270' });

  const changed = itemsOf(answer);
  expect(changed.map(({ stockItemId }) => stockItemId).toSorted(), 'garlic and salt have not changed').toEqual(
    [oil.id, garlicOil.id, dressing.id].toSorted(),
  );
  const rows = await kitchen.rows(ledger.warehouse);
  for (const item of changed) expect(item, 'as in the stock').toEqual(rows.get(item.stockItemId));
  expect(averagesBefore(answer)).toEqual(new Map([[oil.id, '250'], [garlicOil.id, '290'], [dressing.id, '150']]));
  await expectAverages(kitchen, chain, [[oil, '260'], [garlicOil, '300'], [dressing, '155'], [garlic, '400'], [salt, '50']]);
  await expectCalculatedAnew(kitchen, ledger);
});

test('a corrected price of an opening balance does the same', async ({ kitchen }) => {
  const chain = await prepareChain(kitchen);
  const { ledger, oil, garlic, garlicOil, dressing, opening } = chain;

  // 2 x 240 becomes 2 x 320: 160 more for 8 l. The garlic becomes dearer by 100 for a kilogram.
  const answer = await ledger.correct('stocktake', opening, { 1: '320', 2: '500' });

  expect(itemsOf(answer).map(({ stockItemId }) => stockItemId).toSorted()).toEqual(
    [oil.id, garlic.id, garlicOil.id, dressing.id].toSorted(),
  );
  await expectAverages(kitchen, chain, [[oil, '270'], [garlic, '500'], [garlicOil, '320'], [dressing, '165']]);
  await expectCalculatedAnew(kitchen, ledger);
});

test('goods that are used up: their price changes only what has been made of them', async ({ kitchen }) => {
  const [oil, sauce] = await Promise.all([kitchen.goods(), kitchen.preparation()]);
  const recipe = await kitchen.recipe(sauce, '1', [take(oil, '1')]);
  const ledger = new Ledger(kitchen);
  const receipt = await ledger.receive([[oil, '2', '100']], 30);
  await ledger.cook(recipe, '2', 20);

  const answer = await ledger.correct('goods_receipt', receipt, { 1: '110' });

  expect(itemsOf(answer), 'the oil was 0 roubles and still is').toMatchObject([{ stockItemId: sauce.id, quantity: '2', cost: '220', averagePrice: '110' }]);
  expect(averagesBefore(answer)).toEqual(new Map([[sauce.id, '100']]));
  await expectCalculatedAnew(kitchen, ledger);
});

test('a price of something that came after the cooking leaves the sauce alone', async ({ kitchen }) => {
  const [oil, sauce] = await Promise.all([kitchen.goods(), kitchen.preparation()]);
  const recipe = await kitchen.recipe(sauce, '1', [take(oil, '1')]);
  const ledger = new Ledger(kitchen);
  await ledger.receive([[oil, '2', '100']], 30);
  await ledger.cook(recipe, '1', 20);
  const later = await ledger.receive([[oil, '1', '200']], 10);

  const answer = await ledger.correct('goods_receipt', later, { 1: '300' });

  expect(itemsOf(answer)).toMatchObject([{ stockItemId: oil.id, quantity: '2', cost: '400', averagePrice: '200' }]);
  await ledger.check('after the correction');
});

test('a price can become 0 and another one again, and nothing is left of the first one', async ({ kitchen }) => {
  const chain = await prepareChain(kitchen);
  const { ledger, receipt, oil } = chain;
  const before = await kitchen.rows(ledger.warehouse);

  await ledger.correct('goods_receipt', receipt, { 1: '0', 2: '0' });
  await ledger.check('for nothing');
  await expectAverages(kitchen, chain, [[oil, '60']]);
  await ledger.correct('goods_receipt', receipt, { 1: '33.33' });
  await ledger.check('with an average that does not end');
  await ledger.correct('goods_receipt', receipt, { 1: '260', 2: '250' });

  expect(await kitchen.rows(ledger.warehouse), 'the same as in the beginning to the last digit').toEqual(before);
});

test.describe('a document that is recorded late', () => {
  test('a receipt from before the cooking changes the sauce and what is made of it', async ({ kitchen }) => {
    const chain = await prepareChain(kitchen);
    const { ledger, oil, garlicOil, dressing } = chain;

    // 8 l for 2000 and 8 l for 2400 make 275, 25 more than before.
    await ledger.receive([[oil, '8', '300']], 45);

    await expectAverages(kitchen, chain, [[oil, '275'], [garlicOil, '315'], [dressing, '162.5']]);
    await expectCalculatedAnew(kitchen, ledger);
  });

  test('its answer has the items of the receipt and not everything that has changed', async ({ kitchen, stock }) => {
    const { ledger, oil } = await prepareChain(kitchen);
    const body = documentOf(ledger.warehouse, [documentLine(oil, '8', '300')], { happenedAt: minutesAgo(45) });

    const answer = await stock.record('goods_receipt', body);

    // 12 l are left of 16 l for 4400.
    expect(itemsOf(answer)).toMatchObject([{ stockItemId: oil.id, quantity: '12', cost: '3300', averagePrice: '275' }]);
  });

  test('a receipt from between two cookings changes only the second one', async ({ kitchen }) => {
    const [oil, sauce, other] = await Promise.all([kitchen.goods(), kitchen.preparation(), kitchen.preparation()]);
    const recipe = await kitchen.recipe(sauce, '1', [take(oil, '1')]);
    const second = await kitchen.recipe(other, '1', [take(oil, '1')]);
    const ledger = new Ledger(kitchen);
    await ledger.receive([[oil, '3', '100']], 60);
    await ledger.cook(recipe, '1', 50);
    await ledger.cook(second, '1', 30);

    await ledger.receive([[oil, '2', '200']], 40);

    const rows = await kitchen.rows(ledger.warehouse);
    expect(rows.get(sauce.id)).toMatchObject({ cost: '100' });
    expect(rows.get(other.id), '2 for 200 and 2 for 400').toMatchObject({ cost: '150' });
    await expectCalculatedAnew(kitchen, ledger);
  });

  test('a cooking from before another one takes its share first', async ({ kitchen }) => {
    const [oil, sauce, other] = await Promise.all([kitchen.goods(), kitchen.preparation(), kitchen.preparation()]);
    const recipe = await kitchen.recipe(sauce, '1', [take(oil, '1')]);
    const second = await kitchen.recipe(other, '1', [take(oil, '1')]);
    const ledger = new Ledger(kitchen);
    await ledger.receive([[oil, '3', '100']], 60);
    await ledger.receive([[oil, '1', '300']], 40);
    // 4 for 600: 150 each.
    await ledger.cook(recipe, '2', 30);
    expect((await kitchen.rows(ledger.warehouse)).get(sauce.id)).toMatchObject({ cost: '300' });

    const answer = await ledger.cook(second, '2', 50);

    expect(costOf(answer), 'the price of that moment, before the dear oil came').toBe('200');
    const rows = await kitchen.rows(ledger.warehouse);
    expect(rows.get(sauce.id), '1 for 100 and 1 for 300 were left').toMatchObject({ quantity: '2', cost: '400' });
    expect(itemsOf(answer).find(({ stockItemId }) => stockItemId === oil.id)).toMatchObject({ quantity: '0', cost: '0', averagePrice: null });
    await expectCalculatedAnew(kitchen, ledger);
  });

  test('a cooking of the inner preparation from before the outer one changes the outer one', async ({ kitchen }) => {
    const [oil, inner, outer] = await Promise.all([kitchen.goods(), kitchen.preparation(), kitchen.preparation()]);
    const innerRecipe = await kitchen.recipe(inner, '1', [take(oil, '1')]);
    const outerRecipe = await kitchen.recipe(outer, '1', [take(inner, '1')]);
    const ledger = new Ledger(kitchen);
    await ledger.open([[oil, '10', '300'], [inner, '1', '100']], 60);
    await ledger.cook(outerRecipe, '1', 30);

    await ledger.cook(innerRecipe, '1', 40);

    expect((await kitchen.rows(ledger.warehouse)).get(outer.id), 'half of 100 and 300').toMatchObject({ cost: '200' });
    await expectCalculatedAnew(kitchen, ledger);
  });
});

test('another warehouse with the same goods and the same sauce does not notice anything', async ({ kitchen }) => {
  const [oil, sauce] = await Promise.all([kitchen.goods(), kitchen.preparation()]);
  const recipe = await kitchen.recipe(sauce, '1', [take(oil, '1')]);
  const [here, there] = [new Ledger(kitchen), new Ledger(kitchen)];
  const receipts: string[] = [];
  for (const ledger of [here, there]) {
    receipts.push(await ledger.receive([[oil, '2', '100']], 30));
    await ledger.cook(recipe, '1', 20);
  }

  await here.correct('goods_receipt', receipts[0] ?? '', { 1: '200' });
  await here.receive([[oil, '2', '300']], 25);

  await here.check('here');
  await there.check('there');
});

test('a warehouse with a long life: late documents and corrections in any order, exact after every step', async ({ kitchen, stock }) => {
  test.setTimeout(240_000);
  const random = createRandom(600_300);
  const goods = await Promise.all([kitchen.goods(), kitchen.goods('l'), kitchen.goods('piece')]);
  const [first, second, third] = await Promise.all([kitchen.preparation(), kitchen.preparation('l'), kitchen.preparation()]);
  const some = (item: Named, limit: number) => take(item, randomQuantity(random, limit));
  const recipes = [
    await kitchen.recipe(first, '1.3', goods.map((item) => some(item, 2))),
    await kitchen.recipe(second, '0.7', [take(first, '0.3'), ...goods.slice(1).map((item) => some(item, 1))]),
    await kitchen.recipe(third, '3', [take(second, '0.2'), take(first, '0.2'), ...goods.slice(0, 1).map((item) => some(item, 1))]),
  ];
  const price = () => `${random(400)}.${10 + random(90)}`;
  const ledger = new Ledger(kitchen);
  const priced: { readonly kind: 'stocktake' | 'goods_receipt'; readonly id: string }[] = [
    { kind: 'stocktake', id: await ledger.open(goods.map((item) => [item, `${10 + random(20)}.${100 + random(900)}`, price()] as const), 1000) },
  ];
  const user = await stock.user();
  const count = { cooked: 0, refused: 0, late: 0, corrected: 0 };

  for (let step = 0; step < 60; step += 1) {
    const kind = random(10);
    // Every third document or so happened long before the ones that are there already.
    const isLate = random(3) === 0;
    const minutes = isLate ? 200 + random(700) : 190 - step * 3;
    if (kind < 2) {
      const lines = goods.map((item) => [item, randomQuantity(random, 12), price()] as const);
      priced.push({ kind: 'goods_receipt', id: await ledger.receive(lines, minutes) });
      count.late += Number(isLate);
    } else if (kind < 4) {
      const document = priced[random(priced.length)];
      if (!document) throw new Error('There is always the opening balance');
      const answer = await ledger.correct(document.kind, document.id, { [1 + random(3)]: price() });
      const rows = await kitchen.rows(ledger.warehouse);
      for (const item of itemsOf(answer)) expect(item).toEqual(rows.get(item.stockItemId));
      count.corrected += 1;
    } else {
      const recipe = recipes[random(recipes.length)];
      if (!recipe) throw new Error('There are three recipes');
      const [quantity, happenedAt] = [randomQuantity(random, 3), minutesAgo(minutes)];
      if (ledger.canCook(recipe, quantity, happenedAt)) {
        await ledger.cook(recipe, quantity, minutes);
        count.cooked += 1;
        count.late += Number(isLate);
      } else {
        const answer = await kitchen.api.sendCooking(cookingOf(ledger.warehouse, recipe, quantity, { happenedAt }), user);
        expect(answer.body, `step ${step + 1}: ${answerText(answer)}`).toMatchObject({ error: 'not_enough' });
        count.refused += 1;
      }
    }
    await ledger.check(`step ${step + 1}`);
  }
  await expectCalculatedAnew(kitchen, ledger);
  for (const [what, times] of Object.entries(count)) expect(times, `the life had ${what} documents`).toBeGreaterThanOrEqual(5);
  const rows = [...(await kitchen.rows(ledger.warehouse)).values()];
  for (const { quantity, name } of rows) expect(compareExact(quantity, '0'), name).toBeGreaterThanOrEqual(0);
});
