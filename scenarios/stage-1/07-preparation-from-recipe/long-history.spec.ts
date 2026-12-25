import { createRandom, randomQuantity } from '../../support/exact-stock.js';
import { take } from '../../support/kitchen-api.js';
import { expect, Ledger, test } from '../../support/kitchen-system.js';
import type { Named } from '../../support/stock-api.js';

/**
 * RMS need not calculate a long history from its first document every time. Wherever it begins, a document may come right
 * before that place, right at it or right after it. Large deliveries make a history long in a short time.
 */
test.describe.configure({ mode: 'default', timeout: 180_000 });

const RECEIPTS = 12;
const LINES = 200;
const BETWEEN_RECEIPTS_MS = 10;
const HOUR_MS = 3_600_000;

test('a history of thousands of lines: late documents around every moment, exact to the last digit', async ({ kitchen }) => {
  const random = createRandom(2_400);
  const goods = await Promise.all([kitchen.goods(), kitchen.goods('l'), kitchen.goods('piece'), kitchen.goods()]);
  const [oil, salt] = goods as [Named, Named, ...Named[]];
  const [sauce, dressing] = await Promise.all([kitchen.preparation(), kitchen.preparation('l')]);
  const ofSauce = await kitchen.recipe(sauce, '1.3', [take(oil, '0.7'), take(salt, '0.3')]);
  const ofDressing = await kitchen.recipe(dressing, '0.7', [take(sauce, '0.2'), take(oil, '0.1')]);
  const price = () => `${random(400)}.${10 + random(90)}`;
  const delivery = (lines: number) => Array.from({ length: lines }, (_, index) => [goods[index % goods.length] ?? oil, randomQuantity(random, 9), price()] as const);
  const ledger = new Ledger(kitchen);
  const start = Date.now() - HOUR_MS;
  const moments = Array.from({ length: RECEIPTS }, (_, index) => start + index * BETWEEN_RECEIPTS_MS);
  const receipts: string[] = [];
  for (const moment of moments) receipts.push(await ledger.receive(delivery(LINES), new Date(moment)));
  await ledger.check('after the deliveries');

  await test.step('a cooking and a receipt around each of them, from the last one to the first', async () => {
    for (const moment of moments.toReversed()) {
      for (const away of [1, 0, -1]) {
        const happenedAt = new Date(moment + away);
        await ledger.receive(delivery(1), happenedAt);
        // Before the very first delivery there is nothing to cook from.
        if (moment + away >= start) await ledger.cook(ofSauce, '1', happenedAt);
        await ledger.check(`${away} ms from the delivery at ${moment - start}`);
      }
    }
  });

  await test.step('a corrected price of any of them, and then a cooking of now', async () => {
    for (const receipt of [receipts[0], receipts[5], receipts.at(-1)]) {
      await ledger.correct('goods_receipt', receipt ?? '', { [1 + random(LINES)]: price() });
      await ledger.check('after a correction');
      await ledger.cook(ofDressing, '0.5', 1);
      await ledger.check('after a cooking of now');
    }
  });

  await kitchen.recalculate();
  await ledger.check('calculated anew');
  expect(ledger.exact().cookings.length).toBeGreaterThan(30);
});
