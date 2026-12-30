import { take } from '../../support/kitchen-api.js';
import { Shop } from '../../support/sales-system.js';
import { Desk, expect, test } from '../../support/to-deal-with-system.js';

/** By the books less than nothing: somebody has not written down a receipt or a cooking. Nobody says that anything is lost. */
test.describe.configure({ mode: 'default', timeout: 90_000 });

/** In minutes ago. */
const [OPENED, SOLD, RESCUED, SOLD_AGAIN] = [600, 300, 200, 100];

test('3.4 litres of milk are missing by the books: item, warehouse, how much, and not a rouble', async ({ venue }) => {
  const shop = venue.shop();
  const desk = new Desk(shop);
  const milk = await shop.goods('l');
  const latte = await shop.dish([take(milk, '0.2')]);
  await shop.open([[milk, '5', '80']], OPENED);
  // 42 cups take 8.4 litres.
  await shop.sell(shop.shift([shop.receipt(SOLD, shop.line(latte, '42'))]));

  const { belowZero, priceRises, unknownDishes } = await desk.shown();
  expect(belowZero).toEqual([
    { warehouseId: shop.warehouse.id, warehouseName: shop.warehouse.name, venueName: venue.name, stockItemId: milk.id, name: milk.name, unit: 'l', kind: 'goods', quantity: '-3.4', since: belowZero[0]?.since ?? null },
  ]);
  expect([shop.iso(SOLD), null], 'since the sale, or not told').toContain(belowZero[0]?.since ?? null);
  expect({ priceRises, unknownDishes }).toEqual({ priceRises: [], unknownDishes: [] });
  await desk.check('below zero');
});

test('exactly nothing is not less than nothing', async ({ desk }) => {
  const { shop } = desk;
  const [milk, cream] = [await shop.goods('l'), await shop.goods('l')];
  const latte = await shop.dish([take(milk, '0.2'), take(cream, '0.2')]);
  await shop.open([[milk, '2', '80'], [cream, '1.999', '200']], OPENED);
  await shop.sell(shop.shift([shop.receipt(SOLD, shop.line(latte, '10'))]));
  expect((await desk.shown()).belowZero.map(({ stockItemId, quantity }) => [stockItemId, quantity])).toEqual([[cream.id, '-0.001']]);
  await desk.check('the milk is used up');
});

test('it goes by itself: the forgotten receipt, a count, or a shift that the till has corrected', async ({ desk }) => {
  const { shop } = desk;
  const [milk, cream, eggs] = [await shop.goods('l'), await shop.goods('l'), await shop.goods('piece')];
  const [latte, raf, omelette] = [await shop.dish([take(milk, '0.2')]), await shop.dish([take(cream, '0.1')]), await shop.dish([take(eggs, '3')])];
  await shop.open([[milk, '1', '80'], [cream, '1', '200'], [eggs, '10', '12']], OPENED);
  const shift = shop.shift([shop.receipt(SOLD, shop.line(latte, '10'), shop.line(raf, '20')), shop.receipt(SOLD - 1, shop.line(omelette, '5'))]);
  await shop.sell(shift);
  expect((await desk.shown()).belowZero).toHaveLength(3);
  await desk.check('all three');

  await shop.receive([[milk, '10', '80']], SOLD + 100);
  await desk.check('the receipt was from before the sale');
  await shop.count([[cream, '0']], RESCUED);
  await desk.check('counted: the shelf is empty');
  await shop.sell({ ...shift, receipts: [shift.receipts[0] ?? shop.receipt(SOLD), { ...shop.receipt(SOLD - 1, shop.line(omelette, '3')), number: shift.receipts[1]?.number ?? null }] });
  await desk.expectNothing('and three omelettes instead of five');
});

test('a preparation says that it is one: a cooking may be missing', async ({ desk }) => {
  const { shop } = desk;
  const sauce = await shop.preparation();
  const caesar = await shop.dish([take(sauce, '0.03')]);
  await shop.open([[sauce, '0.05', '300']], OPENED);
  await shop.sell(shop.shift([shop.receipt(SOLD, shop.line(caesar, '10'))]));
  expect((await desk.shown()).belowZero).toMatchObject([{ stockItemId: sauce.id, kind: 'preparation', unit: 'kg', quantity: '-0.25' }]);
  await desk.check('the sauce');
});

test('one item in two warehouses: each of them for itself, also if there is enough in the other one', async ({ desk, trade }) => {
  const { shop } = desk;
  const other = new Desk(new Shop(trade));
  const milk = await shop.goods('l');
  const latte = await shop.dish([take(milk, '0.2')]);
  other.shop.knows([], [{ ...milk, kind: 'goods' }]);
  await shop.open([[milk, '1', '80']], OPENED);
  await other.shop.open([[milk, '100', '80']], OPENED);
  await shop.sell(shop.shift([shop.receipt(SOLD, shop.line(latte, '10'))]));
  await desk.check('here');
  await other.expectNothing('there are a hundred litres');
});

test('since when: from the sale that has gone below zero without a break until now, or nothing at all is said', async ({ desk }) => {
  const { shop } = desk;
  const milk = await shop.goods('l');
  const latte = await shop.dish([take(milk, '0.2')]);
  await shop.open([[milk, '1', '80']], OPENED);
  await shop.receive([[milk, '3', '80']], RESCUED);
  await shop.sell(shop.shift([shop.receipt(SOLD, shop.line(latte, '10')), shop.receipt(SOLD_AGAIN, shop.line(latte, '15')), shop.receipt(SOLD_AGAIN - 50, shop.line(latte, '5'))]));
  // -1 after the first sale, 2 after the receipt, -1 after the second sale and -2 after the third.
  await desk.check('below zero for the second time');
  expect([shop.iso(SOLD_AGAIN), null]).toContain((await desk.shown()).belowZero[0]?.since ?? null);
});

test('several of them stand by name, however much is missing', async ({ desk }) => {
  const { shop } = desk;
  const items = [await shop.goods('l'), await shop.goods('l'), await shop.goods('l'), await shop.goods('l')];
  const dish = await shop.dish(items.map((item, index) => take(item, String(1 + ((index * 7) % 5)))));
  await shop.open(items.map((item) => [item, '1', '10'] as const), OPENED);
  await shop.sell(shop.shift([shop.receipt(SOLD, shop.line(dish, '2'))]));
  const names = (await desk.shown()).belowZero.map(({ name }) => name);
  expect(names).toEqual(items.map(({ name }) => name).toSorted());
  await desk.check('four of them');
});
