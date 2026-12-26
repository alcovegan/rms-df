import { createRandom, randomQuantity } from '../../support/exact-stock.js';
import { take } from '../../support/kitchen-api.js';
import { itemsOf, minutesAgo } from '../../support/stock-api.js';
import { counted, countedRowsOf, countOf } from '../../support/stock-counts-api.js';
import { expect, fourKilograms, S4, said, test } from '../../support/stock-counts-system.js';
import { PETR } from '../../support/stock-system.js';
import type { TrainingShift } from '../../support/training-till.js';

/**
 * What a count finds and what is there afterwards, to the last digit. `shop.count` compares the answer and `shop.check`
 * the stock, the shifts and every count with whole numbers. The most important ones are written here by hand too.
 */
test.describe.configure({ mode: 'default', timeout: 90_000 });

test('S4: by the books 4 kg, counted 3.2: 0.8 kg are missing for 282.48, and the average stays', async ({ counts, shop, stock }) => {
  const { chicken, shift } = await fourKilograms(shop);
  // 5120 for 14.5 kg. 10.5 kg have left for 5120 x 10.5 / 14.5 = 3707.5862068966.
  expect(await shop.readStock()).toEqual({ [chicken.id]: { quantity: '4', cost: '1412.4137931034', averagePrice: '353.1' } });
  const body = countOf(shop.warehouse, [counted(chicken, '3.2')], { happenedAt: shop.iso(S4.count) });

  const answer = await counts.send(body, await stock.user(PETR));

  // 1412.4137931034 x 0.8 / 4 = 282.48275862068, and 1129.9310344827 are left.
  const row = { stockItemId: chicken.id, name: chicken.name, unit: 'kg', quantity: '3.2', cost: '1129.9310344827', averagePrice: '353.1' };
  expect(answer).toMatchObject({ status: 201, body: { id: body.id } });
  expect(countedRowsOf(answer)).toEqual([{ ...row, bookQuantity: '4', quantityDifference: '-0.8', costDifference: '-282.4827586207' }]);
  expect(await stock.onlyRow(shop.warehouse)).toEqual(row);
  const difference = { bookQuantity: '4', quantityDifference: '-0.8', costDifference: '-282.4827586207' };
  expect(await counts.show(body.id)).toEqual({
    id: body.id,
    warehouseId: shop.warehouse.id,
    warehouseName: shop.warehouse.name,
    happenedAt: body.happenedAt,
    userName: PETR,
    lines: [{ lineNumber: 1, stockItemId: chicken.id, name: chicken.name, unit: 'kg', kind: 'goods', counted: '3.2', ...difference, atRecording: difference }],
    shortageCost: '282.4827586207',
    surplusCost: '0',
  });
  shop.rememberCount(body);
  await shop.check('after the count');
  expect((await shop.costsOf(shift)).costing.cost, 'what was sold costs what it cost').toBe('3707.5862068966');
});

test('more than the books say comes at the average, and the average stays', async ({ shop }) => {
  const { chicken } = await fourKilograms(shop);

  const [row] = await shop.count([[chicken, '4.5']], S4.count);

  // 5120 / 14.5 x 0.5 = 176.5517241379
  expect(row).toMatchObject({ quantity: '4.5', cost: '1588.9655172413', averagePrice: '353.1', quantityDifference: '0.5', costDifference: '176.5517241379' });
  await shop.check('after the count');
});

test('exactly what the books say: nothing changes', async ({ shop }) => {
  const { chicken } = await fourKilograms(shop);
  const before = await shop.readStock();

  const [row] = await shop.count([[chicken, '4']], S4.count);

  expect(row).toMatchObject({ bookQuantity: '4', quantityDifference: '0', costDifference: '0' });
  expect(await shop.readStock()).toEqual(before);
  await shop.check('after the count');
});

test('nothing is left, then something is found, then it is gone again: always at the last average', async ({ shop }) => {
  const oil = await shop.goods('l');
  // 3 l for 200: an average that never ends.
  await shop.receive([[oil, '1', '100'], [oil, '2', '50']], 200);

  const [none] = await shop.count([[oil, '0']], 150);
  expect(none).toMatchObject({ quantity: '0', cost: '0', averagePrice: null, quantityDifference: '-3', costDifference: '-200' });
  await shop.check('nothing is left');
  const [some] = await shop.count([[oil, '0.5']], 100);
  expect(some, '200 / 3 x 0.5').toMatchObject({ bookQuantity: '0', quantityDifference: '0.5', costDifference: '33.3333333333', averagePrice: '66.67' });
  await shop.check('half a litre was found');
  await shop.count([[oil, '0']], 50);
  await shop.count([[oil, '0']], 40);
  await shop.check('nothing twice');
});

test('more was sold than recorded: the count closes the minus with its own money', async ({ shop }) => {
  const [oil, salt] = [await shop.goods('l'), await shop.goods()];
  const dish = await shop.dish([take(oil, '1'), take(salt, '1')]);
  await shop.open([[oil, '1', '100'], [salt, '1', '10']], 200);
  const sold = await shop.sell(shop.shift([shop.receipt(150, shop.line(dish, '3'))]));
  expect(await shop.readStock()).toMatchObject({ [oil.id]: { quantity: '-2', cost: '-200' } });

  const rows = await shop.count([[salt, '0'], [oil, '1.5']], 100);

  const byId = new Map(rows.map((row) => [row.stockItemId, row]));
  // The minus of 200 is gone, and 1.5 l at 100 are there.
  expect(byId.get(oil.id)).toMatchObject({ quantity: '1.5', cost: '150', averagePrice: '100', bookQuantity: '-2', quantityDifference: '3.5', costDifference: '350' });
  expect(byId.get(salt.id)).toMatchObject({ quantity: '0', cost: '0', averagePrice: null, bookQuantity: '-2', quantityDifference: '2', costDifference: '20' });
  expect((await shop.costsOf(sold.number)).costing, 'the cost of the shift does not move').toEqual(sold.costing);
  await shop.receive([[oil, '1', '300']], 50);
  await shop.check('a delivery after the count meets no minus');
});

test('goods opened with nothing at a price are found at that price', async ({ shop }) => {
  const oil = await shop.goods('l');
  await shop.open([[oil, '0', '340.5']], 200);

  const [row] = await shop.count([[oil, '2']], 100);

  expect(row).toMatchObject({ quantity: '2', cost: '681', costDifference: '681' });
  await shop.check('after the count');
});

test('a price is the last average and never the one of a crumb', async ({ shop }) => {
  const oil = await shop.goods('l');
  const dish = await shop.dish([take(oil, '1')], { output: '3' });
  await shop.receive([[oil, '1', '100'], [oil, '2', '50']], 200);
  // A third of 8.999999997 portions: 2.999999999 l leave for 199.9999999333.
  await shop.sell(shop.shift([shop.receipt(150, shop.line(dish, '8.999999997', '100'))]));
  expect(await shop.readStock(), 'the crumb itself would cost 66.70 a litre').toMatchObject({ [oil.id]: { quantity: '0.000000001', cost: '0.0000000667' } });

  const [row] = await shop.count([[oil, '1000']], 100);

  // 200 / 3 x 999.999999999
  expect(row).toMatchObject({ bookQuantity: '0.000000001', costDifference: '66666.6666666' });
  await shop.check('after the count');
});

test('several items at once: each has its own difference, the answer is by name, and what was not counted stays', async ({ counts, shop, stock }) => {
  const items = [await shop.goods('piece'), await shop.goods('l'), await shop.preparation(), await shop.goods()] as const;
  const [eggs, oil, sauce, salt] = items;
  await shop.open([[eggs, '30', '12'], [oil, '2.5', '250'], [sauce, '1.2', '300'], [salt, '7', '20']], 200);
  // Not by name: the lines stay as they were written, the answer does not.
  const lines = [sauce, eggs, oil].toSorted((one, other) => (one.name > other.name ? -1 : 1)).map((item) => counted(item, '2'));
  const body = countOf(shop.warehouse, lines, { happenedAt: shop.iso(100) });

  const answer = await counts.send(body, await stock.user());
  expect(answer.status).toBe(201);
  shop.rememberCount(body);

  const names = [sauce, eggs, oil].map(({ name }) => name).toSorted((one, other) => one.localeCompare(other, 'ru'));
  expect(itemsOf(answer).map(({ name }) => name)).toEqual(names);
  const shown = await counts.show(body.id);
  expect(shown.lines.map(({ stockItemId }) => stockItemId)).toEqual(lines.map(({ stockItemId }) => stockItemId));
  expect(shown.lines.map(({ kind }) => kind).toSorted()).toEqual(['goods', 'goods', 'preparation']);
  // 28 eggs at 12 and half a litre at 250 are missing, 0.8 kg of the sauce at 300 are too much. Nobody sets one off against the other.
  expect([shown.shortageCost, shown.surplusCost]).toEqual(['461', '240']);
  await shop.check('after the count');
  expect(await shop.readStock()).toMatchObject({ [salt.id]: { quantity: '7', cost: '140' } });
});

test('the smallest and the largest quantity that somebody can type', async ({ shop }) => {
  const [oil, salt] = [await shop.goods('l'), await shop.goods()];
  await shop.receive([[oil, '3', '9999999.99'], [salt, '3', '0.01']], 200);
  await shop.count([[oil, '0.001'], [salt, '999999.999']], 150);
  await shop.check('almost nothing and almost a million');
  await shop.count([[oil, '999999.999'], [salt, '0.001']], 100);
  await shop.check('the other way round');
});

test('later deliveries and sales go on from what was counted, at the same average', async ({ shop }) => {
  const oil = await shop.goods('l');
  const dish = await shop.dish([take(oil, '1')]);
  await shop.receive([[oil, '10', '100']], 300);
  await shop.receive([[oil, '10', '200']], 250);
  await shop.count([[oil, '15']], 200);
  const sold = await shop.sell(shop.shift([shop.receipt(150, shop.line(dish, '10'))]));

  expect(sold.costing.cost, 'ten at 150, as if nobody had counted').toBe('1500');
  await shop.receive([[oil, '5', '250']], 100);
  expect(await shop.readStock()).toEqual({ [oil.id]: { quantity: '10', cost: '2000', averagePrice: '200' } });
  await shop.check('after the delivery');
});

test('a count of now is taken, and one of five minutes ahead by the clock of the database too', async ({ counts, shop, stock }) => {
  const oil = await shop.goods('l');
  await shop.receive([[oil, '3', '100']], 60);
  const user = await stock.user();
  for (const [minutes, quantity] of [[0, '2'], [-4, '1']] as const) {
    const answer = await counts.send(countOf(shop.warehouse, [counted(oil, quantity)], { happenedAt: minutesAgo(minutes) }), user);
    expect(said(answer).status, `${-minutes} minutes ahead`).toBe(201);
    expect(await stock.onlyRow(shop.warehouse)).toMatchObject({ quantity });
  }
});

test('a warehouse with a long life: counts among documents, cookings, corrections and shifts in any order, exact after every step', async ({ shop, stock, trade }) => {
  test.setTimeout(300_000);
  const random = createRandom(9_122_026);
  const goods = [await shop.goods(), await shop.goods('l'), await shop.goods('piece')] as const;
  const sauce = await shop.preparation();
  const recipe = await trade.kitchen.recipe(sauce, '1.3', goods.map((item) => take(item, randomQuantity(random, 1))));
  const dishes = [
    await shop.dish(goods.map((item) => take(item, randomQuantity(random, 2))), { output: '0.7' }),
    await shop.dish([take(sauce, '0.31'), ...goods.slice(1).map((item) => take(item, randomQuantity(random, 1)))], { price: '99' }),
  ];
  const price = () => `${random(400)}.${10 + random(90)}`;
  const priced = [{ kind: 'stocktake' as const, id: await shop.open(goods.map((item) => [item, `${20 + random(20)}`, price()] as const), 2000) }];
  await shop.cook(recipe, '1', 1990);
  const shifts: TrainingShift[] = [];
  const receipts = (count: number) => Array.from({ length: count }, () => shop.receipt(random(1800), ...dishes.map((dish) => shop.line(dish, `${1 + random(3)}`))));
  const seen = { documents: 0, corrected: 0, counted: 0, loaded: 0, changed: 0, cooked: 0 };

  for (let step = 1; step <= 40; step += 1) {
    const [kind, minutes] = [random(12), random(1700)];
    const [document, shift] = [priced[random(priced.length)], shifts[random(shifts.length)]];
    if (kind < 2) {
      await shop.receive(goods.map((item) => [item, randomQuantity(random, 9), price()] as const), minutes);
      seen.documents += 1;
    } else if (kind < 3 && document) {
      await shop.correct(document.kind, document.id, { [1 + random(3)]: price() });
      seen.corrected += 1;
    } else if (kind < 7) {
      const items = [...goods, sauce].filter(() => random(3) > 0).concat(goods[0]);
      await shop.count([...new Set(items)].map((item) => [item, random(4) === 0 ? '0' : randomQuantity(random, 20)] as const), minutes);
      seen.counted += 1;
    } else if (kind < 9) {
      try {
        await shop.cook(recipe, randomQuantity(random, 1), minutes);
        seen.cooked += 1;
      } catch (error) {
        expect(String(error)).toContain('not_enough');
      }
    } else if (kind < 10 && shift) {
      const changed = { ...shift, receipts: [...shift.receipts.slice(1), ...receipts(1)] };
      shifts[shifts.indexOf(shift)] = changed;
      await shop.put(changed);
      // Neither the sum nor the number of receipts has to tell that it has changed.
      await stock.shifts.waitForSuccesses();
      seen.changed += 1;
    } else {
      const next = shop.shift(receipts(1 + random(3)));
      shifts.push(next);
      await shop.sell(next);
      seen.loaded += 1;
    }
    await shop.check(`step ${step}`);
  }
  for (const [what, times] of Object.entries(seen)) expect(times, `the life had ${what}`).toBeGreaterThanOrEqual(1);
  const before = await shop.readStock();

  await trade.kitchen.recalculate();

  expect(await shop.readStock()).toEqual(before);
  await shop.check('after everything was calculated again');
});
