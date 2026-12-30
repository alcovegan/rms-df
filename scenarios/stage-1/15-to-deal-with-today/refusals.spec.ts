import { randomUUID } from 'node:crypto';

import { Shop } from '../../support/sales-system.js';
import { NOT_FOUND, RECORDED_DIFFERENTLY, refusal, said, USER_UNKNOWN, WRONG } from '../../support/stock-counts-system.js';
import { ANNA, OLGA } from '../../support/stock-system.js';
import { type ReviewedRise, riseReviewOf, withoutExtraCost } from '../../support/to-deal-with-api.js';
import { Desk, expect, test } from '../../support/to-deal-with-system.js';

/**
 * Every refusal beside its nearest legal case. After a refusal nothing is there, and the same number can be used again. The
 * reviews here do not tell the money, so each refusal has the reason that it is named after: `signed-sum.spec.ts` is about the money.
 */
test.describe.configure({ mode: 'default', timeout: 120_000 });

const CHANGED_MEANWHILE = refusal(409, 'changed_meanwhile');
const MOST_AT_ONCE = 200;

async function twoDearer(desk: Desk) {
  const [oil, salt] = [await desk.item(['100', '120'], '10', 'l'), await desk.item(['100', '130'])];
  const [ofOil, ofSalt] = withoutExtraCost(riseReviewOf([await desk.shownRise(oil), await desk.shownRise(salt)])).priceRises;
  if (!ofOil || !ofSalt) throw new Error('Two of them');
  return { oil, salt, ofOil, ofSalt };
}

test('a review that says something wrong', async ({ desk, trade, stock }) => {
  const { ofOil, ofSalt } = await twoDearer(desk);
  const user = await stock.user();
  const good = riseReviewOf([ofOil, ofSalt]);
  const { price: _price, ...withoutPrice } = ofOil;
  const wrong: Readonly<Record<string, unknown>> = {
    'nothing at all': {},
    'no number of its own': { priceRises: good.priceRises },
    'a number that is none': { ...good, id: '7' },
    'no rise': { ...good, priceRises: [] },
    'more than 200': { ...good, priceRises: Array.from({ length: MOST_AT_ONCE + 1 }, () => ({ ...ofOil, stockItemId: randomUUID() })) },
    'one of them twice': { ...good, priceRises: [ofOil, ofSalt, ofOil] },
    'one of them twice with another receipt': { ...good, priceRises: [ofOil, { ...ofOil, lastReceiptId: ofSalt.lastReceiptId }] },
    'a warehouse that is no id': { ...good, priceRises: [{ ...ofOil, warehouseId: 'склад' }] },
    'an item that is no id': { ...good, priceRises: [{ ...ofOil, stockItemId: 'масло' }] },
    'a receipt that is no id': { ...good, priceRises: [{ ...ofOil, lastReceiptId: 'вчера' }] },
    'no price': { ...good, priceRises: [withoutPrice] },
    'a price that is a number of JSON': { ...good, priceRises: [{ ...ofOil, price: 120 }] },
    'a price with a comma': { ...good, priceRises: [{ ...ofOil, price: '120,0' }] },
    'a price in words': { ...good, priceRises: [{ ...ofOil, price: 'дорого' }] },
    'money that is a number of JSON': { ...good, priceRises: [{ ...ofOil, extraCost: 200 }] },
    'money with a comma': { ...good, priceRises: [{ ...ofOil, extraCost: '200,0' }] },
    'not a list': { ...good, priceRises: ofOil },
  };
  await trade.kitchen.expectNoTrace(async () => {
    for (const [what, body] of Object.entries(wrong)) expect.soft(said(await desk.api.send(body, user)), what).toEqual(WRONG);
  });
  await desk.check('both are still open');
  expect((await desk.api.send(good, user)).status, 'and the right one goes under the same number').toBe(201);
});

test('nobody, or somebody whom nobody knows', async ({ desk, trade, stock }) => {
  const { ofOil } = await twoDearer(desk);
  const body = riseReviewOf([ofOil]);
  await trade.kitchen.expectNoTrace(async () => {
    expect(said(await desk.api.send(body, undefined))).toEqual(USER_UNKNOWN);
    expect(said(await desk.api.send(body, { id: randomUUID() }))).toEqual(USER_UNKNOWN);
  });
  expect((await desk.api.send(body, await stock.user())).status).toBe(201);
});

test('what does not exist, alone and beside one that is right', async ({ desk, trade, stock }) => {
  const { oil, ofOil, ofSalt } = await twoDearer(desk);
  const { shop } = desk;
  const opening = await shop.open([[await shop.goods(), '1', '100']], 10);
  const elsewhere = new Desk(new Shop(trade));
  const user = await stock.user();
  await trade.kitchen.expectNoTrace(async () => {
    for (const field of ['warehouseId', 'stockItemId', 'lastReceiptId'] as const) {
      const unknown: ReviewedRise = { ...ofOil, [field]: randomUUID() };
      expect.soft(said(await desk.api.send(riseReviewOf([unknown]), user)), `an unknown ${field}`).toEqual(NOT_FOUND);
      expect.soft(said(await desk.api.send(riseReviewOf([ofSalt, unknown]), user)), `an unknown ${field} beside one that is right`).toEqual(NOT_FOUND);
    }
    // All of these are there, only they do not belong together. Nobody has said which of the two answers that is.
    for (const [what, one] of [
      ['a receipt of another item', { ...ofOil, lastReceiptId: ofSalt.lastReceiptId }],
      ['another warehouse', { ...ofOil, warehouseId: elsewhere.shop.warehouse.id }],
      ['a document that is no receipt', { ...ofOil, lastReceiptId: opening }],
    ] as const) {
      expect.soft([NOT_FOUND, CHANGED_MEANWHILE], what).toContainEqual(said(await desk.api.send(riseReviewOf([ofSalt, one]), user)));
    }
  });
  expect((await desk.shown()).priceRises.map(({ stockItemId }) => stockItemId)).toContain(oil.id);
  await desk.check('nothing was reviewed');
});

test('what is not open with exactly this receipt and this price: nothing at all is recorded, not even the part that is right', async ({ desk, trade, stock }) => {
  const { oil, ofOil, ofSalt } = await twoDearer(desk);
  const { shop } = desk;
  const user = await stock.user();
  const flat = await desk.item(['100', '105']);
  const receiptOf = (itemId: string, place: number) => shop.receipts.filter((receipt) => receipt.itemId === itemId).at(place)?.receiptId ?? '';
  const refused: Readonly<Record<string, ReviewedRise>> = {
    'a kopeck less': { ...ofOil, price: '119.99' },
    'a little more': { ...ofOil, price: '120.0000000001' },
    'the earlier price': { ...ofOil, price: '100' },
    'the receipt before it': { ...ofOil, lastReceiptId: receiptOf(oil.id, 0), price: '100' },
    'an item that has not become dearer': { ...ofOil, stockItemId: flat.id, lastReceiptId: receiptOf(flat.id, 1), price: '105' },
  };
  await trade.kitchen.expectNoTrace(async () => {
    for (const [what, one] of Object.entries(refused)) {
      expect.soft(said(await desk.api.send(riseReviewOf([one]), user)), what).toEqual(CHANGED_MEANWHILE);
      expect.soft(said(await desk.api.send(riseReviewOf([ofSalt, one]), user)), `${what} after one that is right`).toEqual(CHANGED_MEANWHILE);
    }
  });
  await desk.check('both are still open');
  await desk.review();
  await desk.expectNothing('and can be reviewed as they are');
});

test('what the person has looked at has changed: another receipt at the same price, a corrected price, or cheaper again', async ({ desk, trade, stock }) => {
  const { shop } = desk;
  const items = [await shop.goods(), await shop.goods(), await shop.goods()];
  await shop.receive(items.map((item) => [item, '10', '100'] as const), 300);
  const last = await shop.receive(items.map((item) => [item, '10', '120'] as const), 200);
  const seen = withoutExtraCost(riseReviewOf((await desk.shown()).priceRises)).priceRises;
  const [again, corrected, cheaper] = items;
  if (!again || !corrected || !cheaper) throw new Error('Three of them');
  await shop.receive([[again, '1', '120'], [cheaper, '1', '100']], 100);
  await shop.correct('goods_receipt', last, { 2: '121' });
  await trade.kitchen.expectNoTrace(async () => {
    for (const { id, name } of items) {
      const own = seen.filter(({ stockItemId }) => stockItemId === id);
      expect.soft(said(await desk.api.send(riseReviewOf(own), await stock.user())), name).toEqual(CHANGED_MEANWHILE);
    }
  });
  await desk.check('two are open, in another way');
  await desk.review();
  await desk.expectNothing('and can be reviewed as they are now');
});

test('somebody else was faster: the second review is refused as a whole, and what is left can be reviewed', async ({ desk, trade, stock }) => {
  const { oil, salt, ofOil, ofSalt } = await twoDearer(desk);
  const [anna, olga] = [await stock.user(ANNA), await stock.user(OLGA)];
  await desk.review([oil], anna);
  const late = riseReviewOf([ofOil, ofSalt]);
  await trade.kitchen.expectNoTrace(async () => {
    expect(said(await desk.api.send(late, olga))).toEqual(CHANGED_MEANWHILE);
    expect(said(await desk.api.send(riseReviewOf([ofOil]), anna)), 'the same person under another number').toEqual(CHANGED_MEANWHILE);
  });
  await desk.check('the salt is still open');
  expect((await desk.api.send({ ...late, priceRises: [ofSalt] }, olga)).status, 'under the same number: it was free').toBe(201);
  desk.rememberReview([{ stockItemId: salt.id, lastReceiptId: ofSalt.lastReceiptId }]);
  await desk.expectNothing('both');
});

test('a number that is taken by another review', async ({ desk, trade, stock }) => {
  const { salt, ofOil, ofSalt } = await twoDearer(desk);
  const [anna, olga] = [await stock.user(ANNA), await stock.user(OLGA)];
  const body = riseReviewOf([ofOil]);
  expect((await desk.api.send(body, anna)).status).toBe(201);
  await trade.kitchen.expectNoTrace(async () => {
    expect(said(await desk.api.send(body, olga)), 'another person').toEqual(RECORDED_DIFFERENTLY);
    for (const [what, priceRises] of [
      ['another item', [ofSalt]],
      ['one more', [ofOil, ofSalt]],
      ['another price', [{ ...ofOil, price: '121' }]],
    ] as const) {
      expect.soft(said(await desk.api.send({ ...body, priceRises }, anna)), what).toEqual(RECORDED_DIFFERENTLY);
    }
  });
  expect((await desk.shown()).priceRises.map(({ stockItemId }) => stockItemId), 'the salt is still open').toEqual([salt.id]);
});
