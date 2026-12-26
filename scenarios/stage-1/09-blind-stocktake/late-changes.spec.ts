import { query, readRows } from '../../support/database.js';
import { cookingOf, dayAfter, type RecipeBody, shortagesOf, take } from '../../support/kitchen-api.js';
import { answerText } from '../../support/kitchen-system.js';
import type { Shop, Trade } from '../../support/sales-system.js';
import type { StatusAnswer } from '../../support/status-api.js';
import { counted, countOf } from '../../support/stock-counts-api.js';
import { expect, fourKilograms, S4, test } from '../../support/stock-counts-system.js';

/**
 * What was counted stays. What the books had said follows from the documents, like the cost of a sale, so everything from
 * before the count that comes late changes it. `shop.check` compares the figures of now and those of the first answer.
 */
test.describe.configure({ mode: 'default', timeout: 90_000 });

const NOW = 0;

test('a sale from before the count that arrives after it: the shortage gets smaller, the stock stays as counted', async ({ counts, shop, stock }) => {
  const chicken = await shop.goods();
  const dish = await shop.dish([take(chicken, '0.15')]);
  await shop.open([[chicken, '5', '340']], S4.opening);
  await shop.receive([[chicken, '9.5', '360']], S4.delivery);
  const body = countOf(shop.warehouse, [counted(chicken, '3.2')], { happenedAt: shop.iso(S4.count) });
  expect((await counts.send(body, await stock.user())).status).toBe(201);
  shop.rememberCount(body);
  await shop.check('the till has not said anything yet');

  await shop.sell(shop.shift([shop.receipt(S4.sales, shop.line(dish, '70'))]));

  const { lines, shortageCost } = await counts.show(body.id);
  expect(lines).toMatchObject([
    {
      counted: '3.2',
      bookQuantity: '4',
      quantityDifference: '-0.8',
      costDifference: '-282.4827586207',
      // 5120 x 11.3 / 14.5
      atRecording: { bookQuantity: '14.5', quantityDifference: '-11.3', costDifference: '-3990.0689655172' },
    },
  ]);
  expect(shortageCost).toBe('282.4827586207');
  expect(await stock.onlyRow(shop.warehouse)).toMatchObject({ quantity: '3.2', cost: '1129.9310344827' });
  await shop.check('the seventy portions have arrived');
});

test('a delivery from before the count that is recorded after it: more is missing, and what is there costs the new average', async ({ shop }) => {
  const { chicken } = await fourKilograms(shop);
  await shop.count([[chicken, '3.2']], S4.count);

  await shop.receive([[chicken, '1', '360']], 60);

  // 1772.4137931034 for 5 kg: 1.8 kg are missing for 638.0689655172.
  expect(await shop.readStock()).toEqual({ [chicken.id]: { quantity: '3.2', cost: '1134.3448275862', averagePrice: '354.48' } });
  await shop.check('the delivery is recorded');
});

test('another price of a delivery changes the money of the shortage and not its quantity', async ({ counts, shop, stock }) => {
  const { chicken, delivery } = await fourKilograms(shop);
  const body = countOf(shop.warehouse, [counted(chicken, '3.2')], { happenedAt: shop.iso(S4.count) });
  expect((await counts.send(body, await stock.user())).status).toBe(201);
  shop.rememberCount(body);

  await shop.correct('goods_receipt', delivery, { 1: '370' });

  // 5215 for 14.5 kg, 1438.6206896552 for the last four, and a fifth of that.
  expect((await counts.show(body.id)).lines).toMatchObject([
    { bookQuantity: '4', quantityDifference: '-0.8', costDifference: '-287.724137931', atRecording: { quantityDifference: '-0.8', costDifference: '-282.4827586207' } },
  ]);
  await shop.check('after the correction');
});

test('a recipe of a dish with a date in the past changes what the books said', async ({ shop }) => {
  const oil = await shop.goods('l');
  const dish = shop.bareDish();
  await shop.open([[oil, '10', '100']], 300);
  await shop.sell(shop.shift([shop.receipt(200, shop.line(dish, '4'))]));
  await shop.count([[oil, '6']], 100);
  await shop.check('nobody knows what the dish takes');

  await shop.recipe(dish, [take(oil, '1')], { validFrom: dayAfter(shop.local(0).slice(0, 10), -30) });

  await shop.check('four litres were sold, so nothing is missing any more');
  expect(await shop.readStock()).toMatchObject({ [oil.id]: { quantity: '6', cost: '600' } });
});

test('a corrected shift changes what the books said, and nothing after the count', async ({ shop }) => {
  const oil = await shop.goods('l');
  const dish = await shop.dish([take(oil, '1')]);
  await shop.open([[oil, '10', '100']], 300);
  const [before, after] = [shop.receipt(200, shop.line(dish, '4')), shop.receipt(50, shop.line(dish, '2'))];
  const shift = shop.shift([before, after]);
  await shop.sell(shift);
  await shop.count([[oil, '5']], 100);
  expect(await shop.readStock()).toMatchObject({ [oil.id]: { quantity: '3', cost: '300' } });

  await shop.sell({ ...shift, receipts: [{ ...before, lines: [shop.line(dish, '9')] }, after] });

  expect(await shop.readStock()).toMatchObject({ [oil.id]: { quantity: '3', cost: '300' } });
  await shop.check('nine were sold before the count and not four');
});

test('a count between two sales that is recorded after both: neither of them costs anything else', async ({ shop }) => {
  const oil = await shop.goods('l');
  const dish = await shop.dish([take(oil, '1')]);
  await shop.receive([[oil, '1', '100'], [oil, '2', '50'], [oil, '10', '70']], 300);
  const sold = await shop.sell(shop.shift([shop.receipt(200, shop.line(dish, '2')), shop.receipt(50, shop.line(dish, '3'))]));

  await shop.count([[oil, '13']], 100);
  expect((await shop.costsOf(sold.number)).costing).toMatchObject({ foodCost: sold.costing.foodCost });
  await shop.check('two too much');
  // Now the second sale takes more than there is, still at the same average.
  await shop.count([[oil, '1']], 90);
  await shop.check('too little for the second sale');
});

test('counts recorded in another order than they happened: each one compares with the one before it', async ({ counts, shop, stock }) => {
  const oil = await shop.goods('l');
  await shop.open([[oil, '10', '100']], 300);
  const later = countOf(shop.warehouse, [counted(oil, '3')], { happenedAt: shop.iso(50) });
  expect((await counts.send(later, await stock.user())).status).toBe(201);
  shop.rememberCount(later);

  await shop.count([[oil, '6']], 100);

  expect((await counts.show(later.id)).lines, 'seven were missing, now only three').toMatchObject([
    { bookQuantity: '6', quantityDifference: '-3', costDifference: '-300', atRecording: { bookQuantity: '10', quantityDifference: '-7' } },
  ]);
  await shop.check('both counts');
});

test('a count that is recorded late may leave a cooking short: it is not refused, and the cooking takes at the last average', async ({ shop, trade }) => {
  const [oil, sauce] = [await shop.goods('l'), await shop.preparation()];
  const recipe = await trade.kitchen.recipe(sauce, '1', [take(oil, '1')]);
  await shop.open([[oil, '10', '100']], 300);
  await shop.cook(recipe, '8', 100);

  await shop.count([[oil, '5']], 200);

  // Five for 500 and three more that are not there for 300.
  expect(await shop.readStock()).toMatchObject({ [oil.id]: { quantity: '-3', cost: '-300', averagePrice: '100' }, [sauce.id]: { quantity: '8', cost: '800' } });
  await shop.check('three litres are lacking');
  await shop.receive([[oil, '4', '130']], NOW);
  await shop.check('a delivery closes the minus');
});

test('everything from before a count is accepted, only what is older than the opening balance is not', async ({ shop, stock }) => {
  const oil = await shop.goods('l');
  await shop.open([[oil, '10', '100']], 300);
  await shop.count([[oil, '5']], 100);
  await shop.receive([[oil, '3', '130']], 200);
  await shop.check('a delivery between the opening balance and the count');

  const early = { id: countOf(shop.warehouse, []).id, warehouseId: shop.warehouse.id, happenedAt: shop.iso(301), lines: [{ stockItemId: oil.id, quantity: '1', price: '1' }] };
  expect(await stock.api.send('goods_receipt', early, await stock.user())).toMatchObject({ status: 409, body: { error: 'before_first_stocktake' } });
  const opening = { ...early, happenedAt: shop.iso(50) };
  expect(await stock.api.send('stocktake', opening, await stock.user()), 'a count is no opening balance, and there is one already').toMatchObject({ status: 409, body: { error: 'not_first_stocktake' } });
  await shop.check('after the refusals');
});

test('at one moment documents come in the order of recording, and what was sold comes after them', async ({ shop }) => {
  const oil = await shop.goods('l');
  const dish = await shop.dish([take(oil, '1')]);
  await shop.open([[oil, '10', '100']], 100);
  await shop.count([[oil, '8']], 100);
  await shop.receive([[oil, '2', '200']], 100);
  await shop.count([[oil, '9']], 100);
  await shop.sell(shop.shift([shop.receipt(100, shop.line(dish, '4'))]));

  // 8 for 800, 10 for 1200, 9 for 1080, 5 for 600.
  expect(await shop.readStock()).toEqual({ [oil.id]: { quantity: '5', cost: '600', averagePrice: '120' } });
  await shop.check('five things at one moment');
});

test.describe('what a cooking may take around a count', () => {
  interface Prepared {
    readonly shop: Shop;
    readonly trade: Trade;
    readonly recipe: RecipeBody;
  }

  /** A litre of oil and a hundred grams of salt for a kilogram. */
  async function prepare(shop: Shop, trade: Trade) {
    const [oil, salt, sauce] = [await shop.goods('l'), await shop.goods(), await shop.preparation()];
    const recipe = await trade.kitchen.recipe(sauce, '1', [take(oil, '1'), take(salt, '0.1')]);
    await shop.open([[oil, '10', '100'], [salt, '1', '20']], 300);
    return { shop, trade, recipe, oil, salt };
  }

  function send({ shop, trade, recipe }: Prepared, quantity: string, minutes: number): Promise<StatusAnswer> {
    return trade.stock.user().then((user) => trade.kitchen.api.sendCooking(cookingOf(shop.warehouse, recipe, quantity, { happenedAt: shop.iso(minutes) }), user));
  }

  async function expectLacking(prepared: Prepared, quantity: string, minutes: number, lacking: Readonly<Record<string, readonly [string, string]>>): Promise<void> {
    const answer = await send(prepared, quantity, minutes);
    expect(answer.status, answerText(answer)).toBe(409);
    expect(Object.fromEntries(shortagesOf(answer).map(({ stockItemId, needed, available }) => [stockItemId, [needed, available]]))).toEqual(lacking);
  }

  test('before a count there is as much as there was then, however little was found later', async ({ shop, trade }) => {
    const prepared = await prepare(shop, trade);
    const { oil, recipe } = prepared;
    await shop.count([[oil, '2']], 100);

    await expectLacking(prepared, '10.001', 200, { [oil.id]: ['10.001', '10'], ...lackOfSalt(prepared, '1.0001') });
    await shop.cook(recipe, '9', 200);

    await shop.check('one litre was left, and two were found');
  });

  test('after a count there is only what was found', async ({ shop, trade }) => {
    const prepared = await prepare(shop, trade);
    const { oil, recipe } = prepared;
    await shop.count([[oil, '2']], 100);

    await expectLacking(prepared, '2.001', 50, { [oil.id]: ['2.001', '2'] });
    await expectLacking(prepared, '2.001', 100, { [oil.id]: ['2.001', '2'] });
    await shop.cook(recipe, '2', 100);

    await shop.check('everything that was found is cooked, at the moment of the count and after it');
  });

  test('what was taken between the cooking and the count is not there twice, what was taken after the count does not matter', async ({ shop, trade }) => {
    const prepared = await prepare(shop, trade);
    const { oil, recipe } = prepared;
    const dish = await shop.dish([take(oil, '1')]);
    await shop.sell(shop.shift([shop.receipt(150, shop.line(dish, '4')), shop.receipt(50, shop.line(dish, '3'))]));
    await shop.count([[oil, '3']], 100);
    expect(await shop.readStock()).toMatchObject({ [oil.id]: { quantity: '0' } });

    await expectLacking(prepared, '6.5', 200, { [oil.id]: ['6.5', '6'] });
    await shop.cook(recipe, '6', 200);

    await shop.check('nothing was left before the count');
  });

  test('a count of one ingredient says nothing about the other one', async ({ shop, trade }) => {
    const prepared = await prepare(shop, trade);
    const { oil, salt, recipe } = prepared;
    await shop.count([[oil, '9']], 100);
    // 0.8 kg of the salt are left, also for a cooking from before.
    await shop.cook(recipe, '2', 50);

    await expectLacking(prepared, '9', 200, { [salt.id]: ['0.9', '0.8'] });
    await shop.cook(recipe, '8', 200);

    await shop.check('all of the salt is used');
  });

  test('enough because more was found', async ({ shop, trade }) => {
    const prepared = await prepare(shop, trade);
    const { oil, salt, recipe } = prepared;
    await shop.count([[oil, '12'], [salt, '2']], 100);

    await expectLacking(prepared, '12.5', 50, { [oil.id]: ['12.5', '12'] });
    await shop.cook(recipe, '12', 50);

    await shop.check('after the cooking');
  });

  function lackOfSalt({ salt }: { readonly salt: { readonly id: string } }, needed: string) {
    return { [salt.id]: [needed, '1'] } as const;
  }
});

test.describe('every document was accepted, and together they leave a cooking short', () => {
  const [OPENING, EARLY_COOKING, COUNT, LATE_COOKING] = [300, 200, 100, 50];

  /** Ten litres at 100, eight of them cooked, then a count of one from before that, then nine cooked before the count. */
  async function acceptAll(shop: Shop, trade: Trade) {
    const [oil, sauce] = [await shop.goods('l'), await shop.preparation()];
    const recipe = await trade.kitchen.recipe(sauce, '1', [take(oil, '1')]);
    const opening = await shop.open([[oil, '10', '100']], OPENING);
    await shop.cook(recipe, '8', LATE_COOKING);
    await shop.check('eight are cooked');
    await shop.count([[oil, '1']], COUNT);
    await shop.check('one was found before that');
    // Ten were there up to the count, so nobody can refuse it, although neither a sale nor the count has taken the eight away.
    await shop.cook(recipe, '9', EARLY_COOKING);
    await shop.check('nine were cooked before the count');
    return { oil, sauce, recipe, opening };
  }

  test('nothing is refused as a failure, and every figure agrees after each of them and after `pnpm stock:recalculate`', async ({ shop, trade }) => {
    const { oil, sauce, recipe, opening } = await acceptAll(shop, trade);
    // 10 - 9 = 1, exactly what was found. Then one for 100 and seven that are not there for 700.
    expect(await shop.readStock()).toEqual({
      [oil.id]: { quantity: '-7', cost: '-700', averagePrice: '100' },
      [sauce.id]: { quantity: '17', cost: '1700', averagePrice: '100' },
    });
    await trade.kitchen.recalculate();
    await shop.check('calculated anew');

    const dish = await shop.dish([take(oil, '1')]);
    await shop.sell(shop.shift([shop.receipt(150, shop.line(dish, '4')), shop.receipt(70, shop.line(dish, '1'))]));
    await shop.check('sales before the count and after it');
    await shop.correct('stocktake', opening, { 1: '130' });
    await shop.check('another price of the opening balance');
    await shop.count([[oil, '3']], 60);
    await shop.check('a second late count');
    await shop.receive([[oil, '2', '70']], 250);
    await shop.check('a late delivery');

    const answer = await trade.kitchen.api.sendCooking(cookingOf(shop.warehouse, recipe, '1', { happenedAt: shop.iso(NOW) }), await trade.stock.user());
    expect(answer.status, answerText(answer)).toBe(409);
    expect(shortagesOf(answer), 'a new one is refused as always').toMatchObject([{ needed: '1', available: '0' }]);
    await shop.receive([[oil, '20', '110']], 5);
    await shop.cook(recipe, '6', NOW);
    await shop.check('a delivery and a cooking of now');
    await trade.kitchen.recalculate();
    await shop.check('calculated anew at the end');
  });

  test('the same in a long history, wherever the calculation begins', async ({ shop, trade }) => {
    const { oil, recipe } = await acceptAll(shop, trade);
    const salt = await shop.goods();
    const lines = Array.from({ length: 200 }, () => [salt, '0.5', '10'] as const);
    // So many lines that RMS may begin between the count and the later cooking.
    for (const minutes of [96, 94, 92, 90]) await shop.receive(lines, minutes);
    await shop.check('eight hundred lines later');

    for (const [what, act] of [
      ['a delivery right before the later cooking', () => shop.receive([[oil, '1', '150']], LATE_COOKING + 1)],
      ['a count among the lines', () => shop.count([[oil, '0.5']], 93)],
      ['a cooking before everything that is short', () => shop.cook(recipe, '1', EARLY_COOKING + 1)],
      ['a delivery before the count', () => shop.receive([[oil, '3', '90']], EARLY_COOKING + 5)],
    ] as const) {
      await act();
      await shop.check(what);
    }
    await trade.kitchen.recalculate();
    await shop.check('calculated anew');
  });
});

/** Everything that follows from the documents, to the last digit. */
const CALCULATED = ['rms.stock_count_differences', 'rms.stock_balances', 'rms.stock_states', 'rms.costed_sales', 'rms.shift_costs'];

test('all calculated rows are deleted or spoiled, and `pnpm stock:recalculate` makes them again', async ({ shop, stock, trade }) => {
  const { chicken, delivery } = await fourKilograms(shop);
  const oil = await shop.goods('l');
  await shop.receive([[oil, '3', '33.33']], 200);
  await shop.count([[oil, '1'], [chicken, '3.2']], S4.count);
  await shop.count([[chicken, '3.5']], NOW);
  // Now the figures of now are not those of the first answer.
  await shop.correct('goods_receipt', delivery, { 1: '370' });
  await shop.check('before');
  const { container } = stock;
  const differences = () => readRows(container, 'rms.stock_count_differences');
  const before = differences();
  expect(before[0]).toMatchObject({ document_id: expect.any(String) as unknown, line_number: expect.any(Number) as unknown });
  for (const column of ['book_quantity', 'quantity_difference', 'cost_difference']) expect(before[0]).toHaveProperty(column);

  await test.step('nothing is left', async () => {
    query(container, `truncate ${CALCULATED.join(', ')}`);
    await trade.kitchen.recalculate();
    expect(differences()).toEqual(before);
    await shop.check('after everything was deleted');
  });

  await test.step('every difference is wrong by one', async () => {
    query(container, 'update rms.stock_count_differences set book_quantity = book_quantity + 1, quantity_difference = quantity_difference - 1, cost_difference = cost_difference + 1');
    await trade.kitchen.recalculate();
    expect(differences()).toEqual(before);
    await shop.check('after everything was spoiled');
  });

  await shop.count([[chicken, '1']], NOW);
  await shop.receive([[chicken, '1', '360']], S4.count + 1);
  await shop.check('and it goes on from there');
});
