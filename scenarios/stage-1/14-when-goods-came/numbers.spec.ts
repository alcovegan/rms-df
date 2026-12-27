import { randomUUID } from 'node:crypto';

import { countedAfterOf } from '../../support/counted-items-api.js';
import { exactFoodCost } from '../../support/exact-stock.js';
import { take } from '../../support/kitchen-api.js';
import { receiptFor } from '../../support/purchases-api.js';
import { Purchases } from '../../support/purchases-system.js';
import { expect, test } from '../../support/shortages-system.js';
import { documentLine, documentOf, itemsOf } from '../../support/stock-api.js';
import { counted, countOf, CountsApi } from '../../support/stock-counts-api.js';

/**
 * The goods came in the morning, were counted at noon, and somebody records the receipt in the evening. The server could
 * do this before the ticket already, and it has to stay so. `shop.check` compares every digit.
 */
test.describe.configure({ mode: 'default', timeout: 60_000 });

/** In minutes ago. */
const [OPENED, CAME, SOLD, COUNTED, LATER] = [600, 480, 400, 300, 60];
const NOW = 0;

test('4 kg by the books, 9.5 kg brought, 13.5 kg counted: with the time of arrival the stock stays 13.5 kg and nothing is too much', async ({ shop, shelf, stock }) => {
  const chicken = await shop.goods();
  await shop.open([[chicken, '4', '350']], OPENED);
  const body = countOf(shop.warehouse, [counted(chicken, '13.5')], { happenedAt: shop.iso(COUNTED) });
  const counts = new CountsApi(stock.api);
  expect((await counts.send(body, await stock.user())).status).toBe(201);
  shelf.remember(body, await stock.user());
  expect(await counts.show(body.id)).toMatchObject({ surplusCost: '3325', shortageCost: '0', lines: [{ bookQuantity: '4', quantityDifference: '9.5' }] });

  const receipt = documentOf(shop.warehouse, [documentLine(chicken, '9.5', '360')], { happenedAt: shop.iso(CAME) });
  const answer = await stock.record('goods_receipt', receipt);
  shop.remember(receipt, 'goods_receipt');

  // (4 x 350 + 9.5 x 360) / 13.5 = 4820 / 13.5 = 357.037…
  expect(itemsOf(answer)).toMatchObject([{ quantity: '13.5', cost: '4820', averagePrice: '357.04' }]);
  expect(countedAfterOf(answer)).toEqual({ [chicken.id]: body.happenedAt });
  expect(await stock.onlyRow(shop.warehouse)).toMatchObject({ quantity: '13.5', cost: '4820', averagePrice: '357.04' });
  expect(await counts.show(body.id), 'the count agrees now').toMatchObject({
    surplusCost: '0',
    shortageCost: '0',
    lines: [{ counted: '13.5', bookQuantity: '13.5', quantityDifference: '0', costDifference: '0', atRecording: { bookQuantity: '4', quantityDifference: '9.5', costDifference: '3325' } }],
  });
  await shop.check('the receipt is recorded');
  await shelf.expectNothing('nothing is missing');
});

test('the same receipt with the moment of sending still counts on top: 23 kg', async ({ shop, stock }) => {
  const chicken = await shop.goods();
  await shop.open([[chicken, '4', '350']], OPENED);
  await shop.count([[chicken, '13.5']], COUNTED);

  await shop.receive([[chicken, '9.5', '360']], NOW);

  // 13.5 x 350 + 9.5 x 360 = 8145
  expect(await stock.onlyRow(shop.warehouse)).toMatchObject({ quantity: '23', cost: '8145', averagePrice: '354.13' });
  await shop.check('now');
});

test('dishes sold between the arrival and the count cost what they cost with the goods, and so does everything after them', async ({ shop }) => {
  const chicken = await shop.goods();
  const dish = await shop.dish([take(chicken, '0.15')]);
  await shop.open([[chicken, '4', '350']], OPENED);
  // 6 kg are sold where the books know of 4, and 1.5 kg after the count.
  const shift = await shop.sell(shop.shift([shop.receipt(SOLD, shop.line(dish, '40')), shop.receipt(LATER, shop.line(dish, '10'))]));
  await shop.count([[chicken, '7.5']], COUNTED);
  // 7.5 kg at 350: every price is still the one of the opening.
  expect((await shop.costsOf(shift.number)).costing).toMatchObject({ cost: '2625' });

  await shop.receive([[chicken, '9.5', '360']], CAME);

  // 4820 for 13.5 kg, so 7.5 kg are worth 7.5 x 357.037… = 2677.777…
  const cost = '2677.7777777778';
  expect((await shop.costsOf(shift.number)).costing).toMatchObject({ cost, foodCost: String(Number(exactFoodCost(cost, '22500'))) });
  expect(await shop.readStock()).toEqual({ [chicken.id]: { quantity: '6', cost: '2142.2222222222', averagePrice: '357.04' } });
  await shop.check('after the late receipt');
});

test('a shortage that somebody has dealt with opens again when goods of before the count come late, and a smaller surplus goes away', async ({ shop, shelf }) => {
  const [chicken, oil] = [await shop.goods(), await shop.goods('l')];
  await shop.open([[chicken, '4', '350'], [oil, '2', '100']], OPENED);
  await shelf.count([[chicken, '3.2'], [oil, '7']], COUNTED);
  await shelf.review();
  await shelf.expectNothing('all of it is dealt with');

  await shop.receive([[chicken, '1', '360'], [oil, '5', '110']], CAME);

  expect(await shelf.shown(chicken)).toMatchObject({ quantity: '1.8', reviewedBefore: { quantity: '0.8' } });
  expect(await shop.readStock()).toMatchObject({ [chicken.id]: { quantity: '3.2' }, [oil.id]: { quantity: '7', cost: '750' } });
  await shelf.check('the chicken is missing even more, the oil agrees');
  await shop.check('both items');
});

test('a receipt by an order keeps the time of arrival too: the order shows it, and the count stays', async ({ shop, stock, trade }) => {
  const purchases = new Purchases(trade.kitchen);
  const chicken = await shop.goods();
  await shop.open([[chicken, '4', '350']], OPENED);
  const deal = await purchases.deal([[chicken, '10', '350']], shop.warehouse);
  await shop.count([[chicken, '13.5']], COUNTED);
  const body = { ...receiptFor(deal.body, [documentLine(chicken, '9.5', '360')], { happenedAt: shop.iso(CAME) }), id: randomUUID() };

  const answer = await stock.record('goods_receipt', body);
  shop.remember(body, 'goods_receipt');
  deal.remember(body);

  expect(countedAfterOf(answer)).toEqual({ [chicken.id]: shop.iso(COUNTED) });
  expect((await deal.check('half a kilogram less and dearer')).receipts).toMatchObject([{ happenedAt: shop.iso(CAME) }]);
  expect(await stock.onlyRow(shop.warehouse)).toMatchObject({ quantity: '13.5', cost: '4820' });
  await shop.check('by an order');
});
