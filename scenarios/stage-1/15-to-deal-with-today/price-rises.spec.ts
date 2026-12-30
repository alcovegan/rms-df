import { take } from '../../support/kitchen-api.js';
import { receiptFor } from '../../support/purchases-api.js';
import { Purchases } from '../../support/purchases-system.js';
import { Shop } from '../../support/sales-system.js';
import { documentLine, type Named } from '../../support/stock-api.js';
import { Desk, expect, test } from '../../support/to-deal-with-system.js';

/**
 * Goods that have become dearer, through the API. The numbers of the contract are written by hand, everything else is
 * compared with the fractions of `exact-price-rises.ts`: `desk.check` looks at every field.
 */
test.describe.configure({ mode: 'default', timeout: 90_000 });

/** In minutes ago. */
const [DAY_BEFORE, EARLIER, LATER] = [1_500, 300, 60];

test('chicken for 340 and then 38 kg for 386: from which price to which, by how much, and what it has cost', async ({ desk, venue }) => {
  const shop = venue.shop();
  const own = new Desk(shop);
  const chicken = await shop.goods();
  await shop.receive([[chicken, '10', '340']], DAY_BEFORE);
  await own.expectNothing('the first receipt has nothing to be compared with');
  const last = await shop.receive([[chicken, '38', '386']], LATER);

  const { earlierPrice, price, extraCost, ...rest } = await own.shownRise(chicken);
  expect([earlierPrice, price, extraCost].map(Number)).toEqual([340, 386, 1748]);
  expect(rest).toEqual({
    warehouseId: shop.warehouse.id,
    warehouseName: shop.warehouse.name,
    venueName: venue.name,
    stockItemId: chicken.id,
    name: chicken.name,
    unit: 'kg',
    percent: '13.5',
    since: shop.iso(LATER),
    receipts: 1,
    lastReceiptId: last,
    supplierName: null,
  });
  await own.check('the example of the contract');
  await desk.expectNothing('nothing of it stands at another warehouse');
});

test('exactly 10 % more is no rise, a kopeck above it is one', async ({ desk }) => {
  await desk.item(['340', '374']);
  const above = await desk.item(['340', '374.01']);
  expect((await desk.shown()).priceRises.map(({ stockItemId, percent }) => [stockItemId, percent])).toEqual([[above.id, '10']]);
  await desk.check('374 and 374.01');
});

test('the price falls back, and the rise is gone by itself, also at exactly 10 %', async ({ desk }) => {
  const { shop } = desk;
  const [oil, salt, rice] = [await desk.item(['100', '120'], '10', 'l'), await desk.item(['100', '120']), await desk.item(['100', '120'])];
  await desk.check('all three are dearer');
  await shop.receive([[oil, '1', '104'], [salt, '1', '110'], [rice, '1', '110.01']], 30);
  expect((await desk.shown()).priceRises.map(({ stockItemId }) => stockItemId)).toEqual([rice.id]);
  await desk.check('only the rice is still more than 10 % above 100');
});

test('later receipts belong to the rise, a further rise inside of it too: the earlier price and the beginning stay', async ({ desk }) => {
  const { shop } = desk;
  const oil = await shop.goods('l');
  await shop.receive([[oil, '10', '100']], DAY_BEFORE);
  await shop.receive([[oil, '10', '120']], EARLIER);
  await shop.receive([[oil, '5', '118']], EARLIER - 60);
  const last = await shop.receive([[oil, '10', '150']], LATER);
  const shown = await desk.shownRise(oil);
  // 10 x 20 + 5 x 18 + 10 x 50
  expect([shown.earlierPrice, shown.price, shown.extraCost].map(Number)).toEqual([100, 150, 790]);
  expect(shown).toMatchObject({ percent: '50', since: shop.iso(EARLIER), receipts: 3, lastReceiptId: last });
  await desk.check('three receipts');
});

test('two lines of one item in a receipt have one price together: the money divided by the quantity', async ({ desk }) => {
  const { shop } = desk;
  const [oil, salt] = [await shop.goods('l'), await shop.goods()];
  await shop.receive([[oil, '10', '100'], [salt, '10', '100']], EARLIER);
  // 10 at 100 and 30 at 120 are 115 for one. 30 at 100 and 10 at 130 are 107.50.
  await shop.receive([[oil, '10', '100'], [salt, '30', '100'], [oil, '30', '120'], [salt, '10', '130']], LATER);
  const shown = await desk.shownRise(oil);
  expect([shown.earlierPrice, shown.price, shown.extraCost, shown.receipts].map(Number)).toEqual([100, 115, 600, 1]);
  await desk.check('the salt is not dearer, although one of its lines is');
});

test('a price that does not end keeps ten places, the rest is cut, and it can be reviewed as it is told', async ({ desk }) => {
  const { shop } = desk;
  const oil = await shop.goods('l');
  // 320 / 3 = 106.67 and 370 / 3 = 123.33: 15.6 %, and 3 litres of it were 50 dearer.
  await shop.receive([[oil, '1', '100'], [oil, '2', '110']], EARLIER);
  await shop.receive([[oil, '1', '110'], [oil, '2', '130']], LATER);
  const shown = await desk.shownRise(oil);
  expect([shown.earlierPrice, shown.price]).toEqual(['106.6666666666', '123.3333333333']);
  expect(Number(shown.extraCost).toFixed(2)).toBe('50.00');
  expect(shown.percent).toBe('15.6');
  await desk.check('106.67 and 123.33');
  await desk.review([oil]);
  await desk.expectNothing('reviewed');
});

test('an opening balance is no receipt, and nobody compares with the average price', async ({ desk }) => {
  const { shop } = desk;
  const [oil, salt, rice] = [await shop.goods('l'), await shop.goods(), await shop.goods()];
  await shop.open([[oil, '10', '100'], [salt, '1000', '100'], [rice, '1000', '200']], DAY_BEFORE);
  await shop.receive([[oil, '10', '150'], [salt, '1', '150'], [rice, '1', '100']], EARLIER);
  await desk.expectNothing('the first receipt, dearer than the opening balance');
  // The average of the salt is about 100, that of the rice about 200.
  await shop.receive([[salt, '1', '160'], [rice, '1', '120']], LATER);
  expect((await desk.shownRise(rice)).percent, '120 after 100, far below the average').toBe('20');
  await desk.check('160 after 150 is no rise, far above the average');
});

test('every warehouse has prices of its own', async ({ desk, trade }) => {
  const { shop } = desk;
  const other = new Desk(new Shop(trade));
  const oil = await shop.goods('l');
  other.shop.knows([], [{ ...oil, kind: 'goods' }]);
  await shop.receive([[oil, '10', '100']], EARLIER);
  await other.shop.receive([[oil, '10', '150']], EARLIER - 60);
  await desk.expectNothing('here it was cheap');
  await other.expectNothing('there it was dear from the beginning');
  await other.shop.receive([[oil, '10', '180']], LATER);
  await shop.receive([[oil, '10', '105']], LATER);
  await other.check('dearer there');
  await desk.expectNothing('and not here');
});

test('what came for nothing is no measure for the next price', async ({ desk }) => {
  const oil = await desk.item(['0', '100'], '10', 'l');
  await desk.expectNothing('100 after nothing');
  await desk.shop.receive([[oil, '10', '111']], 10);
  expect(Number((await desk.shownRise(oil)).earlierPrice)).toBe(100);
  await desk.check('111 after 100');
});

test('the order of happening counts, not that of recording', async ({ desk }) => {
  const { shop } = desk;
  const [oil, salt] = [await shop.goods('l'), await shop.goods()];
  await shop.receive([[oil, '10', '120'], [salt, '10', '100']], LATER);
  await shop.receive([[oil, '10', '100'], [salt, '10', '120']], EARLIER);
  expect((await desk.shown()).priceRises.map(({ stockItemId }) => stockItemId), 'the oil has become dearer, the salt cheaper').toEqual([oil.id]);
  await desk.check('recorded the other way round');
});

test('of two receipts at one moment the one recorded later comes later', async ({ desk }) => {
  const { shop } = desk;
  const [oil, salt] = [await shop.goods('l'), await shop.goods()];
  await shop.receive([[oil, '10', '100'], [salt, '10', '120']], LATER);
  await shop.receive([[oil, '10', '120'], [salt, '10', '100']], LATER);
  expect((await desk.shown()).priceRises.map(({ stockItemId }) => stockItemId)).toEqual([oil.id]);
  await desk.check('at the same moment');
});

test('a receipt that is recorded late makes, moves or takes away a rise', async ({ desk }) => {
  const { shop } = desk;
  const [begins, moves, goes] = [await desk.item(['100', '109']), await desk.item(['100', '120']), await desk.item(['100', '120'])];
  await desk.check('at first');
  // Between the two others, one and a half hours ago.
  await shop.receive([[begins, '10', '90'], [moves, '10', '115'], [goes, '10', '110']], 90);
  expect(await desk.shownRise(begins)).toMatchObject({ percent: '21.1', receipts: 1 });
  expect(await desk.shownRise(moves), 'it has begun earlier').toMatchObject({ percent: '20', receipts: 2, since: shop.iso(90) });
  expect((await desk.shown()).priceRises, '100, 110 and 120: no step is large enough').toHaveLength(2);
  await desk.check('one receipt between');
});

test('a corrected price makes a rise larger, takes it away, or shows that there was one', async ({ desk }) => {
  const { shop } = desk;
  const items = [await shop.goods(), await shop.goods(), await shop.goods(), await shop.goods()];
  const lines = (prices: readonly string[]) => items.map((item, index) => [item, '10', prices[index] ?? ''] as const);
  const first = await shop.receive(lines(['100', '100', '100', '100']), EARLIER);
  const last = await shop.receive(lines(['120', '120', '120', '105']), LATER);
  await desk.check('three of four are dearer');
  await shop.correct('goods_receipt', last, { 1: '130', 2: '108', 4: '1050' });
  await desk.check('the last receipt was corrected');
  await shop.correct('goods_receipt', first, { 3: '118', 1: '110' });
  expect((await desk.shown()).priceRises.map(({ stockItemId, percent }) => [stockItemId, percent])).toEqual([[items[3]?.id, '950'], [items[0]?.id, '18.2']]);
  await desk.check('and then the first one');
});

test.describe('28 days: today and the 27 days before it', () => {
  test('a rise that began in the first second of the first day is there, one of a second before is not', async ({ desk }) => {
    const { shop } = desk;
    const [inTime, tooOld] = [await shop.goods('l'), await shop.goods('l')];
    await shop.receive([[inTime, '10', '100'], [tooOld, '10', '100']], await desk.at(35));
    await shop.receive([[tooOld, '10', '120']], await desk.at(28, '23:59:59'));
    await shop.receive([[inTime, '10', '120']], await desk.at(27, '00:00:00'));
    expect((await desk.shown()).priceRises.map(({ stockItemId }) => stockItemId), 'by the clock of the venue').toEqual([inTime.id]);
    await desk.check('the first day');
  });

  test('an old price that has come once more is no news, and a rise inside of the days keeps its later receipts', async ({ desk }) => {
    const { shop } = desk;
    const [old, recent] = [await shop.goods('l'), await shop.goods('l')];
    await shop.receive([[old, '10', '100'], [recent, '10', '100']], await desk.at(50));
    await shop.receive([[old, '10', '120']], await desk.at(40));
    await shop.receive([[recent, '10', '120']], await desk.at(20));
    await shop.receive([[old, '10', '120'], [recent, '10', '120']], await desk.at(1));
    expect(await desk.shownRise(recent), 'compared with a receipt of 50 days ago').toMatchObject({ receipts: 2, percent: '20' });
    await desk.check('the oil of 40 days ago has the price of today');
  });

  test('an old rise that nobody has reviewed never hides a new one: 120 forty days ago and 150 yesterday are 25 % more', async ({ desk }) => {
    const { shop } = desk;
    const [oil, salt] = [await shop.goods('l'), await shop.goods()];
    await shop.receive([[oil, '10', '100'], [salt, '10', '100']], await desk.at(50));
    await shop.receive([[oil, '10', '120'], [salt, '10', '120']], await desk.at(40));
    await desk.expectNothing('older than 28 days: gone by itself');
    const yesterday = await desk.at(1);
    await shop.receive([[oil, '10', '150'], [salt, '10', '132']], yesterday);
    const shown = await desk.shownRise(oil);
    // 30 roubles for each of the 10 litres of yesterday, nothing for those of then.
    expect([shown.earlierPrice, shown.price, shown.extraCost].map(Number)).toEqual([120, 150, 300]);
    expect(shown).toMatchObject({ percent: '25', receipts: 1, since: shop.iso(yesterday) });
    await desk.check('132 is exactly 10 % above 120, although far above 100');
    await desk.review([oil]);
    await desk.expectNothing('and it can be reviewed');
  });

  test('of two receipts at one moment before the 28 days the one recorded later is the last one', async ({ desk }) => {
    const { shop } = desk;
    const [oil, salt] = [await shop.goods('l'), await shop.goods()];
    const longAgo = await desk.at(35);
    await shop.receive([[oil, '10', '100'], [salt, '10', '120']], longAgo);
    await shop.receive([[oil, '10', '120'], [salt, '10', '100']], longAgo);
    await shop.receive([[oil, '10', '140'], [salt, '10', '125']], await desk.at(3));
    expect((await desk.shown()).priceRises.map(({ stockItemId, earlierPrice, percent }) => [stockItemId, Number(earlierPrice), percent])).toEqual([[salt.id, 100, '25'], [oil.id, 120, '16.7']]);
    await desk.check('140 after 120, and 125 after 100');
  });

  test('the comparison begins with the very last receipt before the 28 days, also with one that comes late, and without any with the first one inside', async ({ desk }) => {
    const { shop } = desk;
    const [border, late, young] = [await shop.goods('l'), await shop.goods('l'), await shop.goods('l')];
    await shop.receive([[border, '10', '100'], [late, '10', '100']], await desk.at(35));
    await shop.receive([[border, '10', '120']], await desk.at(28, '23:59:59'));
    await shop.receive([[border, '10', '140'], [late, '10', '140'], [young, '10', '100']], await desk.at(27, '00:00:00'));
    await shop.receive([[young, '10', '120']], await desk.at(3));
    expect((await desk.shownRise(border)).percent, '140 after 120').toBe('16.7');
    expect((await desk.shownRise(late)).percent, '140 after 100').toBe('40');
    expect((await desk.shownRise(young)).percent, 'both inside').toBe('20');
    await desk.check('three beginnings');
    await shop.receive([[late, '10', '130']], await desk.at(30));
    expect((await desk.shown()).priceRises, '140 after the 130 that nobody had written down').toHaveLength(2);
    await desk.check('one of them was recorded late');
  });
});

test('the supplier is that of the last receipt, if it came for an order', async ({ desk, trade, stock }) => {
  const { shop } = desk;
  const purchases = new Purchases(trade.kitchen);
  const [oil, salt] = [await shop.goods('l'), await shop.goods()];
  await shop.receive([[oil, '10', '100'], [salt, '10', '100']], EARLIER);
  const order = async (item: Named, price: string, minutes: number) => {
    const deal = await purchases.deal([[item, '10', price]], shop.warehouse);
    const body = receiptFor(deal.body, [documentLine(item, '10', price)], { happenedAt: shop.iso(minutes) });
    await stock.record('goods_receipt', body);
    shop.remember(body, 'goods_receipt');
    desk.rememberSupplier(body.id, deal.supplier);
    return deal.supplier;
  };
  const first = await order(oil, '120', LATER);
  await order(salt, '120', LATER);
  expect((await desk.shownRise(oil)).supplierName).toBe(first.name);
  const second = await order(oil, '125', LATER - 10);
  expect((await desk.shownRise(oil)).supplierName, 'another supplier at the new price').toBe(second.name);
  await shop.receive([[salt, '10', '130']], LATER - 10);
  expect((await desk.shownRise(salt)).supplierName, 'bought without an order').toBeNull();
  await desk.check('three suppliers');
});

test('sales, cookings and counts between two receipts change nothing about their prices', async ({ desk, trade }) => {
  const { shop } = desk;
  const [oil, sauce] = [await shop.goods('l'), await shop.preparation()];
  const dish = await shop.dish([take(oil, '0.1')]);
  await shop.open([[oil, '10', '300']], 400);
  await shop.receive([[oil, '10', '100']], EARLIER);
  await shop.sell(shop.shift([shop.receipt(250, shop.line(dish, '20'))]));
  await shop.cook(await trade.kitchen.recipe(sauce, '1', [take(oil, '1')]), '2', 200);
  await shop.count([[oil, '15']], 150);
  await shop.receive([[oil, '10', '120']], LATER);
  expect(await desk.shownRise(oil)).toMatchObject({ percent: '20', receipts: 1 });
  await desk.check('100 and then 120');
  await shop.check('and the stock is what it was');
});
