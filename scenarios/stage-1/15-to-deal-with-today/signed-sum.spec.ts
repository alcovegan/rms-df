import { refusal, said } from '../../support/stock-counts-system.js';
import { OLGA } from '../../support/stock-system.js';
import { riseReviewOf, type RiseReviewBody, withoutExtraCost } from '../../support/to-deal-with-api.js';
import { type Desk, expect, test } from '../../support/to-deal-with-system.js';

/**
 * A review may tell the money that the person has seen. The journal keeps that sum for ever, so nobody signs another one. Who
 * tells nothing is served as before.
 */
test.describe.configure({ mode: 'default', timeout: 90_000 });

const CHANGED_MEANWHILE = refusal(409, 'changed_meanwhile');

/** 10 kg at 100 and 10 kg at 120: 200 roubles more. */
async function dearer(desk: Desk) {
  const { shop } = desk;
  const oil = await shop.goods('l');
  const first = await shop.receive([[oil, '10', '100']], 120);
  await shop.receive([[oil, '10', '120']], 60);
  return { oil, first, seen: riseReviewOf([await desk.shownRise(oil)]) };
}

function told(body: RiseReviewBody, extraCost: string): RiseReviewBody {
  return { ...body, priceRises: body.priceRises.map((rise) => ({ ...rise, extraCost })) };
}

for (const [what, change, extraCost] of [
  // 100 litres for 800 more and 10 for 20 more.
  ['a late receipt in between', ({ shop }: Desk, { oil }: Awaited<ReturnType<typeof dearer>>) => shop.receive([[oil, '100', '900']], 90), '80200'],
  ['a corrected first price', ({ shop }: Desk, { first }: Awaited<ReturnType<typeof dearer>>) => shop.correct('goods_receipt', first, { 1: '50' }), '700'],
] as const) {
  test(`${what}: the sum of before is refused and leaves nothing, the sum of now is recorded and stands in the journal`, async ({ desk, trade, stock }) => {
    const before = await dearer(desk);
    const { oil, seen } = before;
    const olga = await stock.user(OLGA);
    await change(desk, before);
    const now = await desk.shownRise(oil);
    expect([now.lastReceiptId, now.price], 'neither the last receipt nor its price tells that anything has changed').toEqual([seen.priceRises[0]?.lastReceiptId, seen.priceRises[0]?.price]);
    expect([seen.priceRises[0]?.extraCost, now.extraCost].map(Number)).toEqual([200, Number(extraCost)]);

    await trade.kitchen.expectNoTrace(async () => expect(said(await desk.api.send(seen, olga))).toEqual(CHANGED_MEANWHILE));
    await desk.check('still open');
    const right = riseReviewOf([now], seen.id);
    expect(said(await desk.api.send(right, olga)), 'the number was free').toEqual({ status: 201, body: { id: seen.id } });
    desk.rememberReview([now]);
    await desk.expectNothing('reviewed');
    expect((await desk.api.entriesAbout(oil)).map(({ userName, lines }) => [userName, lines])).toMatchObject([[OLGA, [{ extraCost: right.priceRises[0]?.extraCost }]]]);
  });
}

test('one wrong sum among several: nothing at all is recorded', async ({ desk, trade, stock }) => {
  const [oil, salt] = [await desk.item(['100', '120'], '10', 'l'), await desk.item(['100', '130'])];
  const both = riseReviewOf([await desk.shownRise(oil), await desk.shownRise(salt)]);
  const user = await stock.user();
  await trade.kitchen.expectNoTrace(async () => {
    for (const [index, wrong] of ['200.01', '299.99'].entries()) {
      const priceRises = both.priceRises.map((rise, place) => (place === index ? { ...rise, extraCost: wrong } : rise));
      expect.soft(said(await desk.api.send({ ...both, priceRises }, user)), wrong).toEqual(CHANGED_MEANWHILE);
    }
  });
  expect((await desk.api.send(both, user)).status).toBe(201);
});

test('a sum that does not end is taken as it is told', async ({ desk }) => {
  const { shop } = desk;
  const oil = await shop.goods('l');
  // 320 for 3 litres, and then 2.7 litres at 130: 63 more than at 106.66…
  await shop.receive([[oil, '1', '100'], [oil, '2', '110']], 120);
  await shop.receive([[oil, '1.4', '130'], [oil, '1.3', '129.99']], 60);
  await desk.review([oil]);
  await desk.expectNothing('reviewed with its sum');
});

test('without a sum everything is as before, also after it has changed', async ({ desk, stock }) => {
  const { oil, seen } = await dearer(desk);
  await desk.shop.receive([[oil, '10', '115']], 90);
  const body = withoutExtraCost(seen);
  expect(said(await desk.api.send(body, await stock.user()))).toEqual({ status: 201, body: { id: body.id } });
  desk.rememberReview(body.priceRises);
  await desk.expectNothing('reviewed');
  expect((await desk.api.entriesAbout(oil))[0]?.['lines'], 'the sum of the moment of recording').toMatchObject([{ extraCost: '350' }]);
});

test('the repetition of a recorded review gets its first answer, with its sum and without it, whatever has changed since', async ({ desk, trade, stock }) => {
  const { oil, first, seen } = await dearer(desk);
  const user = await stock.user();
  expect((await desk.api.send(seen, user)).status).toBe(201);
  desk.rememberReview(seen.priceRises);
  await desk.shop.correct('goods_receipt', first, { 1: '50' });
  await trade.kitchen.expectNoTrace(async () => {
    for (const body of [seen, withoutExtraCost(seen)]) expect(said(await desk.api.send(body, user))).toEqual({ status: 200, body: { id: seen.id } });
  });
  expect(await desk.api.entriesAbout(oil)).toHaveLength(1);
  await trade.kitchen.expectNoTrace(async () => expect(said(await desk.api.send(told(riseReviewOf(seen.priceRises), '700'), user)), 'and under another number it is not open').toEqual(CHANGED_MEANWHILE));
});
