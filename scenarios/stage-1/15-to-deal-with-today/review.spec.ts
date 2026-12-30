import { randomUUID } from 'node:crypto';

import { addCopiesOfRow, readRows } from '../../support/database.js';
import { Shop } from '../../support/sales-system.js';
import { documentLine, documentOf } from '../../support/stock-api.js';
import { OLGA } from '../../support/stock-system.js';
import { riseReviewOf } from '../../support/to-deal-with-api.js';
import { Desk, expect, test } from '../../support/to-deal-with-system.js';

/** Nobody can undo that something has become dearer. Somebody looks at it, and from then on RMS compares with the new price. */
test.describe.configure({ mode: 'default', timeout: 120_000 });

const MOST_AT_ONCE = 200;
/** In minutes ago: after everything that `desk.item` records. */
const [NEXT, AFTER_IT, LAST] = [40, 30, 20];

test('one of three, then the two others: only what was reviewed goes, and neither stock nor money changes', async ({ desk }) => {
  const { shop } = desk;
  const [oil, salt, rice] = [await desk.item(['100', '120'], '10', 'l'), await desk.item(['10', '12']), await desk.item(['50', '80'])];
  const before = await shop.readStock();
  await desk.review([rice]);
  expect((await desk.shown()).priceRises.map(({ stockItemId }) => stockItemId)).toEqual([oil.id, salt.id]);
  await desk.check('the rice was reviewed');
  await desk.review([oil, salt]);
  await desk.expectNothing('and then the others');
  expect(await shop.readStock()).toEqual(before);
  await shop.check('every digit of the stock');
});

test('the same item in two warehouses goes in one review, and each of them can go alone', async ({ desk, trade }) => {
  const { shop } = desk;
  const other = new Desk(new Shop(trade));
  const oil = await desk.item(['100', '120'], '10', 'l');
  other.shop.knows([], [{ ...oil, kind: 'goods' }]);
  await other.shop.receive([[oil, '10', '70']], 120);
  await other.shop.receive([[oil, '10', '90']], 60);
  await other.review([oil]);
  await other.expectNothing('there');
  await desk.check('and not here');

  await shop.receive([[oil, '1', '125']], NEXT);
  await other.shop.receive([[oil, '1', '100']], NEXT);
  const rises = [await desk.shownRise(oil), await other.shownRise(oil)];
  const body = riseReviewOf(rises);
  expect((await desk.api.send(body, await trade.stock.user())).status).toBe(201);
  desk.rememberReview(rises.slice(0, 1));
  other.rememberReview(rises.slice(1));
  await desk.expectNothing('both at once, here');
  await other.expectNothing('and there');
  expect(await desk.api.entriesAbout(oil), 'one review is one entry').toHaveLength(2);
});

test('after it the next price is compared with the reviewed one: 10 % above it are none, a little more is a new rise', async ({ desk }) => {
  const { shop } = desk;
  const [same, border, dearer] = [await desk.item(['100', '120']), await desk.item(['100', '120']), await desk.item(['100', '120'])];
  await desk.review();
  await shop.receive([[same, '10', '120'], [border, '10', '132'], [dearer, '10', '140']], NEXT);
  const { priceRises } = await desk.shown();
  expect(priceRises).toHaveLength(1);
  // 20 roubles for each of 10 kg, not 20 of the first receipt as well.
  expect([priceRises[0]?.earlierPrice, priceRises[0]?.price, priceRises[0]?.extraCost].map(Number)).toEqual([120, 140, 200]);
  expect(priceRises[0]).toMatchObject({ stockItemId: dearer.id, percent: '16.7', receipts: 1, since: shop.iso(NEXT) });
  await desk.check('compared with 120');
  await desk.review([dearer]);
  await shop.receive([[dearer, '10', '150']], AFTER_IT);
  await desk.expectNothing('150 is not much above the reviewed 140');
  await shop.receive([[dearer, '10', '175']], LAST);
  await desk.check('and the next one is measured anew');
});

test('after a review receipt by receipt: two small steps are none, and the next large one is measured by the receipt before it', async ({ desk }) => {
  const { shop } = desk;
  const oil = await desk.item(['100', '120'], '10', 'l');
  await desk.review();
  await shop.receive([[oil, '10', '130']], NEXT);
  await shop.receive([[oil, '10', '140']], AFTER_IT);
  await desk.expectNothing('130 and 140 after the reviewed 120');
  await shop.receive([[oil, '10', '155']], LAST);
  const shown = await desk.shownRise(oil);
  expect([shown.earlierPrice, shown.price, shown.extraCost, shown.receipts].map(Number)).toEqual([140, 155, 150, 1]);
  await desk.check('155 after 140');
});

test('a price that has fallen after a review and stays low is no news either', async ({ desk }) => {
  const oil = await desk.item(['100', '120'], '10', 'l');
  await desk.review();
  await desk.shop.receive([[oil, '10', '100']], NEXT);
  await desk.expectNothing('as cheap as before');
});

test('if the reviewed receipt gets another price, the review of this item does not count any more, that of the others does', async ({ desk }) => {
  const { shop } = desk;
  const [oil, salt] = [await shop.goods('l'), await shop.goods()];
  await shop.receive([[oil, '10', '100'], [salt, '10', '100']], 120);
  const last = await shop.receive([[oil, '10', '120'], [salt, '10', '120']], 60);
  await desk.review();
  await desk.expectNothing('both were reviewed');
  await shop.correct('goods_receipt', last, { 1: '125' });
  const shown = await desk.shownRise(oil);
  expect([shown.earlierPrice, shown.price, shown.extraCost].map(Number), 'compared with 100 again').toEqual([100, 125, 250]);
  await desk.check('only the oil is open again');
  await desk.review([oil]);
  await desk.expectNothing('reviewed at 125');
  await shop.receive([[oil, '10', '137.5']], NEXT);
  await desk.expectNothing('exactly 10 % above 125');
});

test('a price that is corrected and corrected back: the review counts again, and so does each of two', async ({ desk }) => {
  const { shop } = desk;
  const oil = await shop.goods('l');
  await shop.receive([[oil, '10', '100']], 120);
  const last = await shop.receive([[oil, '10', '120']], 60);
  await desk.review();
  await shop.correct('goods_receipt', last, { 1: '125' });
  expect(Number((await desk.shownRise(oil)).price)).toBe(125);
  await shop.correct('goods_receipt', last, { 1: '120' });
  await desk.expectNothing('the receipt has the reviewed price again');
  await shop.correct('goods_receipt', last, { 1: '130' });
  await desk.review();
  await shop.correct('goods_receipt', last, { 1: '120' });
  await desk.expectNothing('reviewed at 120 and at 130, and it is 120');
  await shop.correct('goods_receipt', last, { 1: '125' });
  await desk.check('nobody has reviewed 125');
  expect((await desk.shown()).priceRises).toHaveLength(1);
});

test('a corrected price of another receipt, or one that comes late before the reviewed one, opens nothing', async ({ desk }) => {
  const { shop } = desk;
  const oil = await shop.goods('l');
  await shop.receive([[oil, '10', '100']], 300);
  const middle = await shop.receive([[oil, '10', '120']], 240);
  await shop.receive([[oil, '10', '130']], 180);
  await desk.review();
  await shop.correct('goods_receipt', middle, { 1: '125' });
  await desk.expectNothing('the reviewed receipt still costs 130');
  await shop.receive([[oil, '10', '90']], 200);
  await desk.expectNothing('one from right before it');
  await shop.receive([[oil, '10', '150']], 60);
  expect(Number((await desk.shownRise(oil)).earlierPrice)).toBe(130);
  await desk.check('the next one is compared with it');
});

test('of two reviews one can lose its receipt: then the earlier one still counts', async ({ desk }) => {
  const { shop } = desk;
  const oil = await desk.item(['100', '120'], '10', 'l');
  await desk.review();
  const second = await shop.receive([[oil, '10', '140']], NEXT);
  await desk.review();
  await shop.correct('goods_receipt', second, { 1: '145' });
  expect(await desk.shownRise(oil), 'compared with the 120 of the first review').toMatchObject({ percent: '20.8', receipts: 1 });
  await desk.check('145 after 120');
});

test('200 go at once', async ({ desk, trade, stock }) => {
  const { shop } = desk;
  const items = Array.from({ length: MOST_AT_ONCE }, (_item, index) => ({ id: randomUUID(), name: `Специя ${String(index + 1).padStart(3, '0')} на пробу`, unit: 'kg' }));
  addCopiesOfRow(trade.container, 'rms.stock_items', items, (await stock.item()).id);
  shop.knows([], items.map((item) => ({ ...item, kind: 'goods' })));
  for (const [minutes, price] of [[120, '100'], [60, '120']] as const) {
    const body = documentOf(shop.warehouse, items.map((item) => documentLine(item, '1', price)), { happenedAt: shop.iso(minutes) });
    await stock.record('goods_receipt', body);
    shop.remember(body, 'goods_receipt');
  }
  expect((await desk.shown()).priceRises).toHaveLength(MOST_AT_ONCE);
  await desk.review();
  await desk.expectNothing('all of them');
});

test('the tables say who has reviewed what, and at which price', async ({ desk, stock }) => {
  const oil = await desk.item(['100', '120.5'], '10', 'l');
  const { lastReceiptId } = await desk.shownRise(oil);
  const olga = await stock.user(OLGA);
  const { id } = await desk.review([oil], olga);
  const [review] = readRows(stock.container, 'rms.price_rise_reviews').filter((row) => row['id'] === id);
  expect(review).toMatchObject({ id, author_id: olga.id });
  expect(Math.abs(Date.parse(String(review?.['recorded_at'])) - Date.now())).toBeLessThan(60_000);
  const lines = readRows(stock.container, 'rms.price_rise_review_lines').filter((row) => row['review_id'] === id);
  expect(lines).toHaveLength(1);
  expect(lines[0]).toMatchObject({ warehouse_id: desk.shop.warehouse.id, stock_item_id: oil.id, receipt_id: lastReceiptId });
  expect(Number(lines[0]?.['price'])).toBe(120.5);
});

test('everything calculated is thrown away and made again: rises, reviews and what is below zero stay', async ({ desk, trade }) => {
  const { shop } = desk;
  const [oil, salt] = [await desk.item(['100', '120'], '1', 'l'), await desk.item(['100', '120'], '1')];
  const dish = await shop.dish([{ stockItemId: oil.id, quantity: '1' }]);
  await desk.review([salt]);
  await shop.sell(shop.shift([shop.receipt(NEXT, shop.line(dish, '5'))]));
  await desk.check('before');
  const before = await desk.shown();
  await trade.kitchen.recalculate();
  await desk.check('after');
  expect(await desk.shown()).toEqual(before);
});
