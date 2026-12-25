import { createRandom, randomQuantity } from '../../support/exact-stock.js';
import { cookingOf, dayAfter, shortagesOf, take } from '../../support/kitchen-api.js';
import { answerText } from '../../support/kitchen-system.js';
import { expect, Shop, test, type Trade } from '../../support/sales-system.js';
import { documentLine, documentOf, itemsOf } from '../../support/stock-api.js';
import type { TrainingShift } from '../../support/training-till.js';

/** Costs of sales follow from the documents. Whatever comes late changes them, and nothing stands in the way of a sale. */
test.describe.configure({ mode: 'default', timeout: 90_000 });

test('S22: another price of the delivery changes the cost of what has been sold since', async ({ shop }) => {
  const [chicken, sauce] = [await shop.goods(), await shop.goods()];
  const caesar = await shop.dish([take(chicken, '0.15'), take(sauce, '0.03')]);
  await shop.open([[chicken, '5', '340'], [sauce, '2', '300']], 200);
  const delivery = await shop.receive([[chicken, '9.5', '360']], 150);
  const sold = await shop.sell(shop.shift([shop.receipt(60, shop.line(caesar, '10'))]));
  expect(sold.costing).toMatchObject({ cost: '619.6551724138', foodCost: '13.8' });

  await shop.correct('goods_receipt', delivery, { 1: '370' });

  const after = await shop.costsOf(sold.number);
  expect(after.costing).toEqual({ state: 'calculated', cost: '629.4827586207', foodCost: '14', revenueWithoutCost: '0' });
  expect(after.versions, 'the till has not changed anything').toEqual(sold.versions);
  await shop.check('after the correction');
});

test('accounting begins in the middle of a shift: earlier sales take nothing and stay without a cost', async ({ shop, trade }) => {
  const chicken = await shop.goods();
  const [caesar, soup] = [await shop.dish([take(chicken, '0.15')]), await shop.dish([take(chicken, '0.1')], { price: '100' })];
  const shift = shop.shift([shop.receipt(120, shop.line(caesar, '2')), shop.receipt(60, shop.line(caesar, '4'), shop.line(soup, '1'))]);
  const before = await shop.sell(shift);
  expect(before.costing).toEqual({ state: 'calculated', cost: null, foodCost: null, revenueWithoutCost: '2800' });
  expect(before.dishes.map(({ problem }) => problem)).toEqual(['no_price_yet', 'no_price_yet']);
  expect(await shop.readStock(), 'nothing has been taken').toEqual({});

  // It is the first document of the chicken: earlier sales are not in its way.
  await shop.open([[chicken, '10', '340']], 90);

  await shop.check('counted between two sales');
  const after = await shop.costsOf(shift.number);
  expect(after.costing, '0.7 kg at 340, and the two portions from before').toMatchObject({ cost: '238', revenueWithoutCost: '900' });
  expect(after.dishes.map(({ dishCode, cost, problem }) => [dishCode, cost, problem])).toEqual([
    [caesar.code, null, 'no_price_yet'],
    [soup.code, '34', null],
  ]);
  expect((await trade.kitchen.rows(shop.warehouse)).get(chicken.id)).toMatchObject({ quantity: '9.3', cost: '3162' });
});

test('a recipe with a date in the past changes the shifts from that day on and no other ones', async ({ shop, trade }) => {
  const chicken = await shop.goods();
  const dish = shop.bareDish();
  await shop.open([[chicken, '100', '100']], 6 * 24 * 60);
  const shiftOf = (daysAgo: number, quantity: string): TrainingShift => {
    const [day, noon] = [shop.local(daysAgo * 24 * 60).slice(0, 10), daysAgo * 24 * 60];
    return shop.shift([shop.receipt(noon, shop.line(dish, quantity))], { accountingDay: day, openedAt: `${day}T00:00:01`, closedAt: `${day}T23:59:59` });
  };
  const [older, middle, newer] = [shiftOf(4, '1'), shiftOf(3, '2'), shiftOf(2, '4')];
  await shop.put(older, middle, newer);
  await shop.check('without a recipe');
  expect((await shop.costsOf(middle.number)).dishes[0]?.problem).toBe('no_recipe');

  await shop.recipe(dish, [take(chicken, '1')], { validFrom: middle.accountingDay });
  await shop.check('from the middle day on');
  expect((await shop.costsOf(older.number)).costing.cost).toBeNull();
  expect((await shop.costsOf(middle.number)).costing.cost).toBe('200');

  // The later recorded one of the same day wins, and one that begins tomorrow is not in force yet.
  await shop.recipe(dish, [take(chicken, '1.5')], { validFrom: middle.accountingDay });
  await shop.recipe(dish, [take(chicken, '9')], { validFrom: dayAfter(shop.local(0).slice(0, 10), 1) });
  await shop.recipe(dish, [take(chicken, '0.5')], { validFrom: '2020-01-01' });
  await shop.recipe(dish, [take(chicken, '4')], { validFrom: newer.accountingDay, output: '2' });
  await shop.check('five recipes');
  const costs = await Promise.all([older, middle, newer].map(async ({ number }) => (await trade.api.waitForCosts(number)).costing.cost));
  expect(costs).toEqual(['50', '300', '800']);
});

test('as soon as something is recorded no shift says that old numbers are calculated', async ({ shop }) => {
  const chicken = await shop.goods();
  const dish = await shop.dish([take(chicken, '1')]);
  await shop.open([[chicken, '100', '100']], 200);
  const delivery = await shop.receive([[chicken, '1', '100']], 150);
  const shift = shop.shift([shop.receipt(60, shop.line(dish, '1'))]);
  await shop.sell(shift);

  // `check` waits for "calculated" and does not look twice.
  for (let round = 1; round <= 4; round += 1) {
    await shop.recipe(dish, [take(chicken, `${round + 1}`)]);
    await shop.check(`recipe ${round}`);
    await shop.correct('goods_receipt', delivery, { 1: `${100 + round * 50}` });
    await shop.check(`price ${round}`);
    await shop.receive([[chicken, '3', `${round * 70}`]], 100);
    await shop.check(`delivery ${round}`);
    await shop.sell({ ...shift, receipts: [shop.receipt(60, shop.line(dish, `${round + 1}`))] });
    await shop.check(`shift ${round}`);
  }
});

/** 10 kg at 100, a recipe that takes one for one, and 8 kg cooked. */
async function cookEight(shop: Shop, trade: Trade) {
  const [oil, sauce] = [await shop.goods(), await shop.preparation()];
  const recipe = await trade.kitchen.recipe(sauce, '1', [take(oil, '1')]);
  const dish = await shop.dish([take(oil, '1')]);
  await shop.open([[oil, '10', '100']], 200);
  await shop.cook(recipe, '8', 100);
  return { oil, sauce, recipe, dish };
}

test('a sale that arrives later leaves an existing cooking short: it takes at the last average, and its sauce keeps the money', async ({ shop, trade }) => {
  const { oil, sauce, dish } = await cookEight(shop, trade);

  await shop.sell(shop.shift([shop.receipt(150, shop.line(dish, '5')), shop.receipt(50, shop.line(dish, '1'))]));

  const rows = await trade.kitchen.rows(shop.warehouse);
  expect(rows.get(oil.id)).toMatchObject({ quantity: '-4', cost: '-400', averagePrice: '100' });
  expect(rows.get(sauce.id)).toMatchObject({ quantity: '8', cost: '800' });
  await shop.check('five kilograms sold before the cooking');

  await shop.receive([[oil, '1', '700']], 140);
  await shop.check('a late delivery before the cooking');
  await shop.receive([[oil, '1.5', '40']], 40);
  await shop.check('a delivery that closes only a part of the minus');
  await shop.receive([[oil, '10', '130']], 30);
  await shop.check('deliveries that close the minus in two steps');
});

test('a new cooking is refused if there is not enough, and what is there is never less than nothing', async ({ shop, trade }) => {
  const { oil, recipe, dish } = await cookEight(shop, trade);
  const user = await trade.stock.user();
  const tryToCook = async (quantity: string, minutes: number) => {
    const answer = await trade.kitchen.api.sendCooking(cookingOf(shop.warehouse, recipe, quantity, { happenedAt: shop.iso(minutes) }), user);
    if (answer.status !== 409) return answerText(answer);
    return shortagesOf(answer).map(({ stockItemId, needed, available }) => [stockItemId, needed, available]);
  };
  await shop.sell(shop.shift([shop.receipt(50, shop.line(dish, '1.5'))]));
  expect(await tryToCook('1', 20), 'two were left by the cooking and one and a half were sold').toEqual([[oil.id, '1', '0.5']]);
  expect(await tryToCook('1', 80), 'before the sale, but then the sale would lack it').toEqual([[oil.id, '1', '0.5']]);

  await shop.sell(shop.shift([shop.receipt(40, shop.line(dish, '7'))]));
  expect(await tryToCook('0.001', 20)).toEqual([[oil.id, '0.001', '0']]);
  await shop.check('refused documents leave nothing behind');

  await shop.receive([[oil, '8', '100']], 30);
  await shop.cook(recipe, '1.5', 20);
  await shop.check('exactly as much as there is');
});

test('deliveries, counting and corrections are never refused because of sales', async ({ shop, trade }) => {
  const [oil, salt] = [await shop.goods(), await shop.goods()];
  const dish = await shop.dish([take(oil, '3'), take(salt, '1')]);
  const delivery = await shop.receive([[oil, '1', '100']], 200);
  await shop.sell(shop.shift([shop.receipt(150, shop.line(dish, '1')), shop.receipt(50, shop.line(dish, '2'))]));
  await shop.check('eight are lacking');

  await shop.correct('goods_receipt', delivery, { 1: '110' });
  await shop.check('a corrected price in the depth');
  await shop.receive([[oil, '0.5', '90'], [salt, '1', '20']], 180);
  await shop.check('too little');
  await shop.open([[await shop.goods(), '1', '5']], 170);
  // The salt has a document from before, so counting it is no opening balance any more, sales or not.
  const recount = documentOf(shop.warehouse, [documentLine(salt, '1', '1')], { happenedAt: shop.iso(10) });
  const answer = await trade.stock.api.send('stocktake', recount, await trade.stock.user());
  expect(answer.body).toEqual({ error: 'not_first_stocktake' });
  await shop.receive([[oil, '20', '130']], 10);
  await shop.check('more than enough');
});

test('the answer to a document tells the stock below zero as it is', async ({ shop, trade }) => {
  const oil = await shop.goods();
  const dish = await shop.dish([take(oil, '4')]);
  await shop.receive([[oil, '1', '100']], 200);
  await shop.sell(shop.shift([shop.receipt(150, shop.line(dish, '1'))]));
  const answer = await trade.stock.record('goods_receipt', documentOf(shop.warehouse, [documentLine(oil, '1', '130')], { happenedAt: shop.iso(60) }));
  expect(itemsOf(answer)).toMatchObject([{ quantity: '-2', cost: '-200', averagePrice: '100' }]);
  expect(await shop.readStock()).toMatchObject({ [oil.id]: { quantity: '-2', cost: '-200', averagePrice: '100' } });
});

test('a corrected shift gives back what it had taken: another dish, another moment, a receipt less, a return', async ({ shop, stock, trade }) => {
  const [oil, salt] = [await shop.goods('l'), await shop.goods()];
  const [fried, salted] = [await shop.dish([take(oil, '1')]), await shop.dish([take(salt, '1')])];
  await shop.open([[oil, '10', '100'], [salt, '10', '10']], 300);
  await shop.receive([[oil, '10', '200']], 100);
  const [first, second] = [shop.receipt(200, shop.line(fried, '2')), shop.receipt(50, shop.line(fried, '1'))];
  const shift = shop.shift([first, second]);
  await shop.sell(shift);
  await shop.check('two receipts');

  await shop.sell({ ...shift, receipts: [first, { ...second, lines: [shop.line(salted, '3')] }] });
  await shop.check('salt instead of oil');

  // Neither the sum nor the number of receipts tells that it has changed.
  await shop.put({ ...shift, receipts: [{ ...first, closedAt: shop.local(20) }, { ...second, lines: [shop.line(salted, '3')] }] });
  await stock.shifts.waitForSuccesses();
  await shop.check('paid after the delivery');
  expect((await trade.api.waitForCosts(shift.number)).versions, 'the moment is a part of the shift').toHaveLength(3);

  const back = shop.receipt(10, shop.line(fried, '-1'));
  const returned = await shop.sell({ ...shift, receipts: [first, back] });
  expect(returned.dishes).toMatchObject([{ dishCode: fried.code, quantity: '1', sum: '450', cost: '200' }]);
  await shop.check('a return brings nothing back into the stock');

  await shop.sell({ ...shift, receipts: [] });
  expect((await trade.api.waitForCosts(shift.number)).costing).toEqual({ state: 'calculated', cost: null, foodCost: null, revenueWithoutCost: '0' });
  await shop.check('nothing sold at all');
});

test('a shift that the till moves to another point of sale gives everything back and takes it there', async ({ shop, trade }) => {
  const other = new Shop(trade);
  const oil = await shop.goods('l');
  const dish = await shop.dish([take(oil, '1')]);
  await shop.open([[oil, '10', '100']], 200);
  await other.open([[oil, '10', '700']], 200);
  const shift = shop.shift([shop.receipt(60, shop.line(dish, '3'))]);
  await shop.sell(shift);
  expect(await shop.readStock()).toMatchObject({ [oil.id]: { quantity: '7' } });

  await trade.stock.till.putShifts({ ...shift, pointOfSale: other.point.id });
  await trade.stock.shifts.waitForSuccesses();

  const { costing, pointOfSale, versions } = await trade.api.waitForCosts(shift.number);
  expect([costing.cost, pointOfSale?.warehouseName, versions.length]).toEqual(['2100', other.warehouse.name, 2]);
  expect(await other.readStock()).toMatchObject({ [oil.id]: { quantity: '7', cost: '4900' } });
  // The shift itself is done. The warehouse that it has left may follow a moment later.
  await expect.poll(() => shop.readStock(), 'as if it had never been sold here').toEqual({ [oil.id]: { quantity: '10', cost: '1000', averagePrice: '100' } });
});

test('a warehouse with a long life: documents, cookings, corrections and shifts in any order, exact after every step', async ({ shop, trade }) => {
  test.setTimeout(300_000);
  const random = createRandom(26_122_025);
  const goods = [await shop.goods(), await shop.goods('l'), await shop.goods('piece')];
  const sauce = await shop.preparation();
  const cooked = await trade.kitchen.recipe(sauce, '1.3', goods.map((item) => take(item, randomQuantity(random, 1))));
  const dishes = [
    await shop.dish(goods.map((item) => take(item, randomQuantity(random, 2))), { output: '0.7' }),
    await shop.dish([take(sauce, '0.31'), ...goods.slice(1).map((item) => take(item, randomQuantity(random, 1)))], { price: '99' }),
    shop.bareDish(),
  ];
  const price = () => `${random(400)}.${10 + random(90)}`;
  const priced = [{ kind: 'stocktake' as const, id: await shop.open(goods.slice(0, 2).map((item) => [item, `${20 + random(20)}`, price()] as const), 2000) }, { kind: 'goods_receipt' as const, id: await shop.receive([[goods[0] ?? sauce, '3', price()], [goods[2] ?? sauce, '22', price()]], 1900) }];
  const shifts: TrainingShift[] = [];
  const receipts = (count: number) =>
    Array.from({ length: count }, () => {
      const lines = dishes.filter(() => random(3) > 0).map((dish) => shop.line(dish, `${1 + random(3)}`));
      const paid = shop.receipt(random(1800), ...(lines.length > 0 ? lines : [shop.line(dishes[0] ?? shop.bareDish(), '1')]));
      return random(5) === 0 ? { ...paid, number: null } : paid;
    });
  const count = { documents: 0, corrected: 0, loaded: 0, changed: 0, cooked: 0, refused: 0 };

  for (let step = 1; step <= 40; step += 1) {
    const [kind, minutes] = [random(12), random(1700)];
    const [document, shift] = [priced[random(priced.length)], shifts[random(shifts.length)]];
    if (kind < 3) {
      priced.push({ kind: 'goods_receipt', id: await shop.receive(goods.map((item) => [item, randomQuantity(random, 9), price()] as const), minutes) });
      count.documents += 1;
    } else if (kind < 5 && document) {
      await shop.correct(document.kind, document.id, { [1 + random(2)]: price() });
      count.corrected += 1;
    } else if (kind < 7) {
      try {
        await shop.cook(cooked, randomQuantity(random, 2), minutes);
        count.cooked += 1;
      } catch (error) {
        expect(String(error)).toContain('not_enough');
        count.refused += 1;
      }
    } else if (kind < 9 && shift) {
      const changed = { ...shift, receipts: [...shift.receipts.slice(1), ...receipts(1)] };
      shifts[shifts.indexOf(shift)] = changed;
      await shop.sell(changed);
      count.changed += 1;
    } else {
      const next = shop.shift(receipts(1 + random(4)));
      shifts.push(next);
      await shop.sell(next);
      count.loaded += 1;
    }
    await shop.check(`step ${step}`);
  }
  for (const [what, times] of Object.entries(count)) expect(times, `the life had ${what}`).toBeGreaterThanOrEqual(1);
  const [stockBefore, shiftsBefore] = [await shop.readStock(), await Promise.all(shifts.map(({ number }) => trade.api.waitForCosts(number)))];
  expect(Object.values(stockBefore).some((row) => JSON.stringify(row).includes('"quantity":"-')), 'something is lacking at the end').toBe(true);

  await trade.kitchen.recalculate();

  expect(await shop.readStock()).toEqual(stockBefore);
  expect(await Promise.all(shifts.map(({ number }) => trade.api.waitForCosts(number)))).toEqual(shiftsBefore);
});
