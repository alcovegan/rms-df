import { randomUUID } from 'node:crypto';

import { Shop } from '../../support/sales-system.js';
import { reviewOf } from '../../support/shortages-api.js';
import { expect, hours, Shelf, test } from '../../support/shortages-system.js';
import { NOT_FOUND, RECORDED_DIFFERENTLY, refusal, said, USER_UNKNOWN, WRONG } from '../../support/stock-counts-system.js';
import { ANNA, OLGA } from '../../support/stock-system.js';

/** Every refusal beside its nearest legal case. After a refusal nothing is there, and the same number can be used again. */
test.describe.configure({ mode: 'default', timeout: 120_000 });

const CHANGED_MEANWHILE = refusal(409, 'changed_meanwhile');
const MOST_AT_ONCE = 200;

/** A litre of oil and two kilograms of salt are missing, and of the rice there is more. */
async function threeCounted(shelf: Shelf) {
  const { shop } = shelf;
  const [oil, salt, rice] = [await shop.goods('l'), await shop.goods(), await shop.goods()];
  await shop.open([[oil, '10', '100'], [salt, '10', '10'], [rice, '10', '50']], hours(30));
  const count = await shelf.count([[oil, '9'], [salt, '8'], [rice, '11']], hours(20));
  return { oil, salt, rice, count, ofOil: { countId: count, stockItemId: oil.id, quantity: '1' }, ofSalt: { countId: count, stockItemId: salt.id, quantity: '2' } };
}

test('a review that says something wrong', async ({ shelf, trade, stock }) => {
  const { ofOil, ofSalt } = await threeCounted(shelf);
  const user = await stock.user();
  const good = reviewOf([ofOil, ofSalt]);
  const wrong: Readonly<Record<string, unknown>> = {
    'nothing at all': {},
    'no number of its own': { shortages: good.shortages },
    'a number that is none': { ...good, id: '7' },
    'no shortage': { ...good, shortages: [] },
    'more than 200': { ...good, shortages: Array.from({ length: MOST_AT_ONCE + 1 }, () => ({ ...ofOil, countId: randomUUID() })) },
    'one of them twice': { ...good, shortages: [ofOil, ofSalt, ofOil] },
    'one of them twice with another quantity': { ...good, shortages: [ofOil, { ...ofOil, quantity: '2' }] },
    'a count that is no id': { ...good, shortages: [{ ...ofOil, countId: 'вчера' }] },
    'an item that is no id': { ...good, shortages: [{ ...ofOil, stockItemId: 'масло' }] },
    'no quantity': { ...good, shortages: [{ countId: ofOil.countId, stockItemId: ofOil.stockItemId }] },
    'a quantity that is a number of JSON': { ...good, shortages: [{ ...ofOil, quantity: 1 }] },
    'a quantity with a comma': { ...good, shortages: [{ ...ofOil, quantity: '1,0' }] },
    'a quantity in words': { ...good, shortages: [{ ...ofOil, quantity: 'литр' }] },
    'not a list': { ...good, shortages: ofOil },
  };
  await trade.kitchen.expectNoTrace(async () => {
    for (const [what, body] of Object.entries(wrong)) expect.soft(said(await shelf.api.send(body, user)), what).toEqual(WRONG);
  });
  await shelf.check('both are still open');
  expect((await shelf.api.send(good, user)).status, 'and the right one goes under the same number').toBe(201);
});

test('nobody, or somebody whom nobody knows', async ({ shelf, trade, stock }) => {
  const { ofOil } = await threeCounted(shelf);
  const body = reviewOf([ofOil]);
  await trade.kitchen.expectNoTrace(async () => {
    expect(said(await shelf.api.send(body, undefined))).toEqual(USER_UNKNOWN);
    expect(said(await shelf.api.send(body, { id: randomUUID() }))).toEqual(USER_UNKNOWN);
  });
  expect((await shelf.api.send(body, await stock.user())).status).toBe(201);
});

test('an unknown count, a document that is none, and an item that nobody has counted then', async ({ shelf, trade, stock }) => {
  const { ofOil, ofSalt } = await threeCounted(shelf);
  const { shop } = shelf;
  const user = await stock.user();
  const flour = await shop.goods();
  const delivery = await shop.receive([[flour, '5', '40']], hours(10));
  await trade.kitchen.expectNoTrace(async () => {
    for (const [what, shortage] of [
      ['an unknown count', { ...ofOil, countId: randomUUID() }],
      ['a delivery', { countId: delivery, stockItemId: flour.id, quantity: '1' }],
      ['an item of another count', { ...ofOil, stockItemId: flour.id }],
      ['an unknown item', { ...ofOil, stockItemId: randomUUID() }],
    ] as const) {
      expect.soft(said(await shelf.api.send(reviewOf([shortage]), user)), what).toEqual(NOT_FOUND);
      expect.soft(said(await shelf.api.send(reviewOf([ofSalt, shortage]), user)), `${what} beside one that is right`).toEqual(NOT_FOUND);
    }
  });
  await shelf.check('nothing was reviewed');
});

test('what is not open with exactly this quantity: nothing at all is recorded, not even the part that is right', async ({ shelf, trade, stock }) => {
  const { rice, count, ofOil, ofSalt } = await threeCounted(shelf);
  const user = await stock.user();
  const refused: Readonly<Record<string, object>> = {
    'a little less': { ...ofOil, quantity: '0.9999999999' },
    'a little more': { ...ofOil, quantity: '1.0000000001' },
    'a surplus': { countId: count, stockItemId: rice.id, quantity: '1' },
  };
  await trade.kitchen.expectNoTrace(async () => {
    for (const [what, shortage] of Object.entries(refused)) {
      expect.soft(said(await shelf.api.send({ ...reviewOf([]), shortages: [shortage] }, user)), what).toEqual(CHANGED_MEANWHILE);
      expect.soft(said(await shelf.api.send({ ...reviewOf([]), shortages: [ofSalt, shortage] }, user)), `${what} after one that is right`).toEqual(CHANGED_MEANWHILE);
    }
  });
  await shelf.check('the salt and the oil are still open');
  await shelf.review();
  await shelf.expectNothing('and can be reviewed as they are');
});

test('a quantity that is none is refused too, whatever the refusal is called', async ({ shelf, trade, stock }) => {
  const { ofOil } = await threeCounted(shelf);
  const user = await stock.user();
  await trade.kitchen.expectNoTrace(async () => {
    for (const quantity of ['0', '-1', '']) {
      const answer = said(await shelf.api.send(reviewOf([{ ...ofOil, quantity }]), user));
      expect.soft([WRONG, CHANGED_MEANWHILE], quantity).toContainEqual(answer);
    }
  });
});

test('what the person has looked at has changed: a late delivery, or another count of the same evening', async ({ shelf, stock }) => {
  const { shop } = shelf;
  const { oil, salt, ofOil, ofSalt } = await threeCounted(shelf);
  const user = await stock.user();
  await shop.receive([[oil, '0.5', '100']], hours(25));
  expect(said(await shelf.api.send(reviewOf([ofOil, ofSalt]), user)), 'one and a half are missing now').toEqual(CHANGED_MEANWHILE);
  // Eleven hours after the first count: they are one run now, and it ends with the second.
  const second = await shelf.count([[salt, '7']], hours(9));
  expect(said(await shelf.api.send(reviewOf([ofSalt]), user)), 'three are missing now').toEqual(CHANGED_MEANWHILE);
  await shelf.check('nothing was reviewed');
  expect((await shelf.api.send(reviewOf([{ countId: ofOil.countId, stockItemId: oil.id, quantity: '1.5' }, { countId: second, stockItemId: salt.id, quantity: '3' }]), user)).status).toBe(201);
  expect(await shelf.api.of(shop.warehouse)).toBeUndefined();
});

test('somebody else was faster: the second review is refused as a whole, and what is left can be reviewed', async ({ shelf, trade, stock }) => {
  const { oil, salt, ofOil, ofSalt } = await threeCounted(shelf);
  const [anna, olga] = [await stock.user(ANNA), await stock.user(OLGA)];
  await shelf.review([oil], anna);
  const late = reviewOf([ofOil, ofSalt]);
  await trade.kitchen.expectNoTrace(async () => {
    expect(said(await shelf.api.send(late, olga))).toEqual(CHANGED_MEANWHILE);
    expect(said(await shelf.api.send(reviewOf([ofOil]), anna)), 'the same person under another number').toEqual(CHANGED_MEANWHILE);
  });
  await shelf.check('the salt is still open');
  expect((await shelf.api.send({ ...late, shortages: [ofSalt] }, olga)).status, 'under the same number: it was free').toBe(201);
  shelf.rememberReview([{ countId: ofSalt.countId, stockItemId: salt.id }], olga.name);
  await shelf.expectNothing('both');
});

test('a number that is taken by another review', async ({ shelf, trade, stock }) => {
  const other = new Shelf(new Shop(trade));
  const [first, second] = [await threeCounted(shelf), await threeCounted(other)];
  const [anna, olga] = [await stock.user(ANNA), await stock.user(OLGA)];
  const body = reviewOf([first.ofOil]);
  expect((await shelf.api.send(body, anna)).status).toBe(201);
  await trade.kitchen.expectNoTrace(async () => {
    expect(said(await shelf.api.send(body, olga)), 'another person').toEqual(RECORDED_DIFFERENTLY);
    for (const [what, shortages] of [
      ['another shortage', [second.ofOil]],
      ['one more', [first.ofOil, first.ofSalt]],
      ['another quantity', [{ ...first.ofOil, quantity: '2' }]],
    ] as const) {
      expect.soft(said(await shelf.api.send({ ...body, shortages }, anna)), what).toEqual(RECORDED_DIFFERENTLY);
    }
  });
  expect(await shelf.api.of(shelf.shop.warehouse)).toMatchObject({ items: [{ name: first.salt.name }] });
  await other.check('and nothing was reviewed in the other warehouse');
});
