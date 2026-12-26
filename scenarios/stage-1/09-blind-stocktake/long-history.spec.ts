import { createRandom, randomQuantity } from '../../support/exact-stock.js';
import { take } from '../../support/kitchen-api.js';
import type { Named } from '../../support/stock-api.js';
import { expect, test } from '../../support/stock-counts-system.js';

/**
 * RMS need not calculate a long history from its first document every time. Wherever it begins, the last average price and
 * the differences of the counts have to be the same. Large deliveries make a history long in a short time.
 */
test.describe.configure({ mode: 'default', timeout: 240_000 });

const ROUNDS = 5;
const LINES = 200;
/** Parts of a round, in minutes. */
const [EMPTIED, FILLED, FOUND] = [0.2, 0.4, 0.6];

test('counts in a history of thousands of lines: the same to the last digit, wherever something late comes in', async ({ shop, trade }) => {
  const random = createRandom(9_240);
  const [oil, salt, eggs] = [await shop.goods('l'), await shop.goods(), await shop.goods('piece')];
  const sauce = await shop.preparation();
  const recipe = await trade.kitchen.recipe(sauce, '1.3', [take(oil, '0.7'), take(eggs, '0.3')]);
  const dish = await shop.dish([take(oil, '0.3'), take(sauce, '0.1')]);
  const price = () => `${random(400)}.${10 + random(90)}`;
  const delivery = (lines: number, ...goods: readonly Named[]) => Array.from({ length: lines }, (_, index) => [goods[index % goods.length] ?? oil, randomQuantity(random, 9), price()] as const);
  const rounds = Array.from({ length: ROUNDS }, (_, index) => 100 - index * 10);
  const deliveries: string[] = [];

  for (const minutes of rounds) {
    deliveries.push(await shop.receive(delivery(LINES, oil, salt, eggs), minutes));
    // A thousandth is left: what it is worth by itself is mostly rounding.
    await shop.count([[oil, '0.001'], [eggs, '7']], minutes - EMPTIED);
    // Nothing happens to the oil while the history grows by hundreds of lines.
    for (const part of [0, 0.01, 0.02]) await shop.receive(delivery(LINES, salt), minutes - FILLED - part);
    // All of it comes at the last average, from before those lines.
    await shop.count([[oil, '900'], [salt, `${1 + random(50)}`]], minutes - FOUND);
    await shop.check(`the round of ${minutes} minutes ago`);
  }

  await test.step('something late in every round, from the last one to the first', async () => {
    for (const minutes of rounds.toReversed()) {
      await shop.receive(delivery(1, oil), minutes - 0.1);
      await shop.count([[oil, randomQuantity(random, 9)]], minutes - 0.5);
      await shop.check(`a late delivery and a late count ${minutes} minutes ago`);
      await shop.cook(recipe, '2', minutes - 5);
      await shop.sell(shop.shift([shop.receipt(minutes - 0.3, shop.line(dish, '3')), shop.receipt(minutes - 6, shop.line(dish, '4'))]));
      await shop.check(`a late cooking and late sales ${minutes} minutes ago`);
    }
  });

  await test.step('a corrected price of the first deliveries', async () => {
    for (const id of deliveries.slice(0, 2)) {
      await shop.correct('goods_receipt', id, { 1: price(), 2: price(), 3: price() });
      await shop.check('after a correction');
    }
  });

  const before = await shop.readStock();
  await trade.kitchen.recalculate();
  expect(await shop.readStock()).toEqual(before);
  await shop.check('calculated anew');
});
