import { mappingOf } from '../../support/json.js';
import { take } from '../../support/kitchen-api.js';
import { expect, test } from '../../support/sales-system.js';
import { parseUtcTime } from '../../support/status-api.js';

/** What the API tells about one shift and its versions, and what the journal says about a till that has changed its mind. */
test.describe.configure({ mode: 'default', timeout: 90_000 });

test('an unknown shift is 404, and what is no id is 400', async ({ trade }) => {
  expect(await trade.api.askForShift('01990000-0000-4000-8000-00000000dead')).toMatchObject({ status: 404, body: { error: 'not_found' } });
  expect(await trade.api.askForShift('242')).toMatchObject({ status: 400, body: { error: 'invalid_request' } });
});

test('a shift by itself says the same as in the list, and more', async ({ shop, stock, trade }) => {
  const oil = await shop.goods('l');
  const dish = await shop.dish([take(oil, '1')]);
  await shop.open([[oil, '9', '100']], 200);
  const { id, number } = await shop.sell(shop.shift([shop.receipt(60, shop.line(dish, '1'))]));

  const ofList = (await stock.api.ask('/api/shifts')).body;
  const own = mappingOf((await trade.api.askForShift(id)).body);

  const shifts = mappingOf(ofList)['shifts'];
  if (!Array.isArray(shifts)) throw new Error('Expected a list of shifts');
  const listed = mappingOf(shifts.find((shift: unknown) => mappingOf(shift)['number'] === number));
  expect(own).toMatchObject(listed);
  expect(Object.keys(own).filter((name) => !(name in listed)).toSorted()).toEqual(['dishes', 'pointOfSale', 'taken', 'versions']);
  for (const shift of shifts) expect(mappingOf(shift), 'every shift tells its cost').toHaveProperty('costing');
});

test('an open shift grows without versions, its closing is no correction, and every change after that is one', async ({ shop, trade }) => {
  const oil = await shop.goods('l');
  const dish = await shop.dish([take(oil, '1')]);
  await shop.open([[oil, '9', '100']], 200);
  const [first, second, third] = [shop.receipt(90, shop.line(dish, '1')), shop.receipt(60, shop.line(dish, '1')), shop.receipt(30, shop.line(dish, '1'))];
  const open = shop.shift([first], { closedAt: null });

  const begun = await shop.sell(open);
  await shop.check('one receipt');
  const grown = await shop.sell({ ...open, receipts: [first, second] });
  await shop.check('two receipts');
  const closed = await shop.sell({ ...open, receipts: [first, second], closedAt: shop.local(20) });
  expect([begun, grown, closed].map(({ id, versions }) => [id, versions.map(({ version }) => version)])).toEqual(Array(3).fill([begun.id, [1]]));
  expect(await trade.api.correctionsOf(begun.id), 'nobody has corrected anything').toEqual([]);

  const corrected = await shop.sell({ ...open, receipts: [first, second, third], closedAt: shop.local(20) });
  await shop.check('a receipt more after the closing');
  expect(corrected.versions.map(({ version, receiptCount, total }) => [version, receiptCount, total])).toEqual([
    [2, 3, '1350'],
    [1, 2, '900'],
  ]);
  const loaded = corrected.versions.map(({ loadedAt }) => parseUtcTime(loadedAt));
  expect(loaded).toEqual(loaded.toSorted((one, other) => other - one));

  // Opened again: that is one more change of a shift that was closed.
  await shop.sell({ ...open, receipts: [first, third], closedAt: null });
  await shop.check('opened again');
  const entries = await trade.api.correctionsOf(begun.id);
  expect(entries.map(({ total, previousTotal, receiptCount, previousReceiptCount }) => [total, previousTotal, receiptCount, previousReceiptCount]), 'the newest first').toEqual([
    ['900', '1350', 2, 3],
    ['1350', '900', 3, 2],
  ]);
  const clocks = entries.map(({ at }) => Math.abs(Date.now() - parseUtcTime(at)));
  expect(Math.max(...clocks), 'by the clock of the database').toBeLessThan(90_000);
});

test('a dish that was renamed in the till stays matched and has a row for every name', async ({ shop }) => {
  const oil = await shop.goods('l');
  const dish = await shop.dish([take(oil, '1')]);
  await shop.open([[oil, '9', '100']], 200);
  const renamed = { ...shop.line(dish, '3'), dishName: 'Салат по новому рецепту' };

  const sold = await shop.sell(shop.shift([shop.receipt(60, shop.line(dish, '1')), shop.receipt(50, renamed)]));

  expect(sold.dishes.map(({ dishCode, dishName, quantity, cost, dish: match }) => [dishCode, dishName, quantity, cost, match])).toEqual([
    [dish.code, renamed.dishName, '3', '300', { id: dish.id, name: dish.name }],
    [dish.code, dish.name, '1', '100', { id: dish.id, name: dish.name }],
  ]);
  await shop.check('two names');
});

test('without a revenue there is a cost but no food cost', async ({ shop }) => {
  const oil = await shop.goods('l');
  const dish = await shop.dish([take(oil, '1')]);
  await shop.open([[oil, '9', '100']], 200);

  const given = await shop.sell(shop.shift([shop.receipt(60, shop.line(dish, '2', '0'))]));
  expect(given.costing).toEqual({ state: 'calculated', cost: '200', foodCost: null, revenueWithoutCost: '0' });
  expect(given.dishes).toMatchObject([{ cost: '200', foodCost: null, problem: null }]);

  const returned = await shop.sell(shop.shift([shop.receipt(60, shop.line(dish, '1')), shop.receipt(50, shop.line(dish, '-2'))]));
  expect(returned.total).toBe('-450');
  expect(returned.costing).toEqual({ state: 'calculated', cost: '100', foodCost: null, revenueWithoutCost: '0' });
  await shop.check('given away and returned');

  const empty = await shop.sell(shop.shift([]));
  expect(empty.costing).toEqual({ state: 'calculated', cost: null, foodCost: null, revenueWithoutCost: '0' });
  expect([empty.dishes, empty.taken]).toEqual([[], []]);
});

test('food cost has one decimal place, and exactly half of it goes up', async ({ shop }) => {
  const oil = await shop.goods('l');
  await shop.open([[oil, '9', '100']], 200);
  // 138.5 of 1000 is 13.85 %, 138.499 of 1000 is less, 1234.5 of 1000 more than everything.
  const [half, less, more] = [
    await shop.dish([take(oil, '1.385')], { price: '1000' }),
    await shop.dish([take(oil, '1.384')], { price: '1000' }),
    await shop.dish([take(oil, '3')], { price: '100' }),
  ];

  const sold = await shop.sell(shop.shift([shop.receipt(60, shop.line(half, '1'), shop.line(less, '1'), shop.line(more, '1'))]));

  const byCode = new Map(sold.dishes.map(({ dishCode, foodCost }) => [dishCode, foodCost]));
  expect([half, less, more].map(({ code }) => byCode.get(code))).toEqual(['13.9', '13.8', '300']);
  // 576.9 of 2100 are 27.4714… %
  expect(sold.costing).toMatchObject({ cost: '576.9', foodCost: '27.5' });
  const alone = await shop.sell(shop.shift([shop.receipt(50, shop.line(half, '1'))]));
  expect(alone.costing.foodCost, 'of the shift too').toBe('13.9');
  await shop.check('two shifts');
});

test('the other ingredients of a dish without a cost are taken all the same, and the shift counts only what is known', async ({ shop }) => {
  const [oil, never] = [await shop.goods('l'), await shop.goods()];
  const [whole, partly] = [await shop.dish([take(oil, '1')]), await shop.dish([take(oil, '2'), take(never, '1')], { price: '300' })];
  await shop.open([[oil, '9', '100']], 200);

  const sold = await shop.sell(shop.shift([shop.receipt(60, shop.line(whole, '1'), shop.line(partly, '1'))]));

  expect(sold.costing).toEqual({ state: 'calculated', cost: '100', foodCost: '13.3', revenueWithoutCost: '300' });
  expect(sold.taken).toEqual([{ stockItemId: oil.id, name: oil.name, unit: 'l', kind: 'goods', quantity: '3', cost: '300' }]);
  await shop.check('six litres are left');
});

test('what was taken stands in the order of the names', async ({ shop }) => {
  const goods = await Promise.all(Array.from({ length: 6 }, () => shop.goods()));
  const dish = await shop.dish(goods.map((item) => take(item, '1')));
  await shop.open(goods.map((item) => [item, '5', '10'] as const), 200);

  const { taken } = await shop.sell(shop.shift([shop.receipt(60, shop.line(dish, '1'))]));

  const names = goods.map(({ name }) => name).toSorted();
  expect(taken.map(({ name }) => name)).toEqual(names);
});
