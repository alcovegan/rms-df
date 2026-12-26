import { randomUUID } from 'node:crypto';

import { changedTables, countRows, databaseClock, readRows } from '../../support/database.js';
import { orderLine, orderOf, receiptFor } from '../../support/purchases-api.js';
import { expect, FARM, test } from '../../support/purchases-system.js';
import { parseUtcTime } from '../../support/status-api.js';
import { documentLine, documentOf, minutesAgo } from '../../support/stock-api.js';
import { ANNA, CHICKEN, OLGA, PETR } from '../../support/stock-system.js';

/** Scenario S1 through the API, and everything that one order may differ in from what has come. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const SHOWN = 100;

test('S1: agreed 350, ordered 10 kg, 9.5 kg came at 360', async ({ purchases, stock }) => {
  const [chicken, anna, petr, farm] = await Promise.all([stock.item(CHICKEN), stock.user(ANNA), stock.user(PETR), purchases.supplierNamed(FARM)]);
  const warehouse = stock.newWarehouse();
  await stock.record('stocktake', documentOf(warehouse, [documentLine(chicken, '5', '340')], { happenedAt: minutesAgo(30) }), anna);
  const price = (await purchases.api.supplier(farm)).prices.find(({ stockItemId }) => stockItemId === chicken.id);
  if (!price) throw new Error('Group M has agreed a price for the chicken');
  expect(price).toMatchObject({ price: '350', unit: 'kg' });

  const startedAt = databaseClock(stock.container);
  const order = orderOf(farm, warehouse, [orderLine('10', price)]);
  expect(await purchases.api.sendOrder(order, anna)).toMatchObject({ status: 201, body: { id: order.id } });

  const about = { id: order.id, userName: ANNA, supplier: farm, warehouse };
  const line = { stockItemId: chicken.id, name: CHICKEN, unit: 'kg', quantity: '10', agreedPrice: '350' };
  await test.step('before the receipt the order waits, and the stock is still 5 kg', async () => {
    const shown = await purchases.api.order(order);
    expect(shown).toEqual({
      ...about,
      at: shown.at,
      state: 'waiting',
      lines: [{ ...line, received: '0', quantityDifference: null, prices: [], overpaid: null }],
      notOrdered: [],
      overpaid: null,
      receipts: [],
    });
    const at = parseUtcTime(shown.at);
    expect(at, 'by the clock of the database').toBeGreaterThanOrEqual(startedAt - 1);
    expect(at).toBeLessThanOrEqual(databaseClock(stock.container) + 1);
    expect(await stock.onlyRow(warehouse)).toMatchObject({ quantity: '5', cost: '1700', averagePrice: '340' });
  });

  const receipt = receiptFor(order, [documentLine(chicken, '9.5', '360')]);
  const answer = await purchases.api.sendReceipt(receipt, petr);
  expect(answer.status, JSON.stringify(answer.body)).toBe(201);
  expect(answer.body, 'the answer is as before').toMatchObject({ id: receipt.id, items: [{ stockItemId: chicken.id, quantity: '14.5', cost: '5120' }] });
  expect(await stock.onlyRow(warehouse)).toMatchObject({ quantity: '14.5', cost: '5120', averagePrice: '353.1' });

  const compared = await purchases.api.order(order);
  expect(compared).toEqual({
    ...about,
    at: compared.at,
    state: 'received',
    lines: [{ ...line, received: '9.5', quantityDifference: '-0.5', prices: [{ price: '360', quantity: '9.5', priceDifference: '10' }], overpaid: '95' }],
    notOrdered: [],
    overpaid: '95',
    receipts: [{ documentId: receipt.id, happenedAt: receipt.happenedAt, userName: PETR }],
  });
  expect((await purchases.api.offAgreement()).map(({ documentId }) => documentId), 'it was agreed').not.toContain(receipt.id);
});

test('several receipts of one order are added up: two prices, less, more, nothing and what nobody has ordered', async ({ purchases, stock }) => {
  const { meat, oil, eggs } = await purchases.goods();
  const [garlic, petr] = await Promise.all([purchases.kitchen.goods(), stock.user(PETR)]);
  const deal = await purchases.deal([[eggs, '30', '12'], [meat, '10', '350'], [oil, '2', '250.5']]);

  await deal.receive([[meat, '4', '360'], [garlic, '1', '200.25'], [meat, '2.5', '349.99']], 20);
  const first = await deal.check('after the first receipt');
  expect(first.lines.map(({ stockItemId }) => stockItemId), 'in the order of the order').toEqual([eggs.id, meat.id, oil.id]);
  // 4 x 10 - 2.5 x 0.01 = 39.975
  expect(first).toMatchObject({
    overpaid: '39.975',
    lines: [
      { name: eggs.name, unit: 'piece', received: '0', quantityDifference: '-30', prices: [], overpaid: '0' },
      { quantityDifference: '-3.5', prices: [{ price: '360' }, { price: '349.99', priceDifference: '-0.01' }], overpaid: '39.975' },
      { received: '0', quantityDifference: '-2' },
    ],
    notOrdered: [{ stockItemId: garlic.id, name: garlic.name, unit: 'kg', received: '1', prices: [{ price: '200.25', quantity: '1' }] }],
  });

  const second = await deal.receive([[eggs, '40', '11'], [meat, '3.5', '360']], 10, petr);
  const both = await deal.check('after the second receipt');
  expect(both.receipts.at(-1)).toEqual({ documentId: second.id, happenedAt: second.happenedAt, userName: PETR });
  // 7.5 x 10 - 0.025 = 74.975, and 40 eggs a rouble cheaper.
  expect(both).toMatchObject({ overpaid: '34.975', lines: [{ quantityDifference: '10', overpaid: '-40' }, { quantityDifference: '0', overpaid: '74.975' }, {}] });

  // It was brought first and written down last.
  await deal.receive([[meat, '1', '349.99'], [oil, '2', '250.5'], [garlic, '0.5', '200']], 40);
  const all = await deal.check('after a receipt that is late');
  expect(all.lines[1]?.prices.map(({ price }) => price), 'in the order in which they first came').toEqual(['349.99', '360']);
  expect(all.lines[2]).toMatchObject({ received: '2', quantityDifference: '0', prices: [{ priceDifference: '0' }], overpaid: '0' });
});

test('a corrected price changes the comparison at once, and the receipt keeps its order', async ({ purchases }) => {
  const { meat, eggs } = await purchases.goods();
  const deal = await purchases.deal([[meat, '10', '350'], [eggs, '30', '12']]);
  const receipt = await deal.receive([[meat, '9.5', '3600'], [eggs, '30', '12'], [meat, '0.5', '360']]);
  expect((await deal.check('a zero too many')).overpaid).toBe('30880');

  await deal.correct(receipt, { 1: '360' });
  const corrected = await deal.check('after the correction');
  expect(corrected.lines[0]).toMatchObject({ quantityDifference: '0', prices: [{ price: '360', quantity: '10', priceDifference: '10' }], overpaid: '100' });
  await deal.correct(receipt, { 1: '350', 2: '11.5', 3: '350' });
  expect((await deal.check('after the second correction')).overpaid).toBe('-15');
});

test('the largest numbers keep all of their digits', async ({ purchases }) => {
  const { meat } = await purchases.goods();
  const deal = await purchases.deal([[meat, '0.001', '0.01']]);
  await deal.receive([[meat, '999999.999', '9999999.99']]);

  const { overpaid, lines } = await deal.check('almost a million at almost ten million');
  expect(overpaid).toBe('9999999970000.00002');
  expect(lines[0]).toMatchObject({ quantityDifference: '999999.998', prices: [{ priceDifference: '9999999.98' }] });
});

test('receipts belong to their own order, also if two orders are the same', async ({ purchases, stock }) => {
  const { meat } = await purchases.goods();
  const [supplier, warehouse] = [purchases.supplier(), stock.newWarehouse()];
  const price = await purchases.agree(supplier, meat, '350');
  const [first, second, third] = [1, 2, 3].map(() => orderOf(supplier, warehouse, [orderLine('10', price)]));
  if (!first || !second || !third) throw new Error('There are three orders');
  for (const order of [first, second, third]) await purchases.order(order);

  await purchases.receive(receiptFor(second, [documentLine(meat, '7', '360')]));
  await purchases.receive(receiptFor(first, [documentLine(meat, '10', '350')]));
  await purchases.receive(documentOf(warehouse, [documentLine(meat, '10', '400')]));

  expect(await purchases.api.order(first)).toMatchObject({ state: 'received', overpaid: '0', lines: [{ received: '10', quantityDifference: '0' }] });
  expect(await purchases.api.order(second)).toMatchObject({ state: 'received', overpaid: '70', lines: [{ received: '7', quantityDifference: '-3' }] });
  expect(await purchases.api.order(third)).toMatchObject({ state: 'waiting', overpaid: null });
  const newest = (await purchases.api.orders()).slice(0, 3).map(({ id }) => id);
  expect(newest, 'the last recorded one stands first').toEqual([third.id, second.id, first.id]);
});

test('an agreed price and an order change nothing of the stock, not even what is calculated beforehand', async ({ kitchen, purchases, stock }) => {
  const { meat } = await purchases.goods();
  const warehouse = stock.newWarehouse();
  await stock.record('stocktake', documentOf(warehouse, [documentLine(meat, '5', '340')], { happenedAt: minutesAgo(30) }));
  const supplier = purchases.supplier();
  const before = await stock.api.stock(warehouse);
  const recordsOf = async (action: () => Promise<unknown>) => {
    const { container } = stock;
    const rows = countRows(container);
    const others = () => [...rows.keys()].filter((name) => /\.(document|stock_|costed|shift_costs|cooking|recipe)/.test(name)).map((name) => readRows(container, name));
    const calculated = others();
    await action();
    expect(others(), 'the documents and everything that is calculated').toEqual(calculated);
    return changedTables(rows, countRows(container)).toSorted();
  };

  expect(await recordsOf(() => purchases.agree(supplier, meat, '350'))).toEqual(['rms.agreed_prices', 'rms.audit_log']);
  const [price] = (await purchases.api.supplier(supplier)).prices;
  if (!price) throw new Error('The price is in force');
  const order = orderOf(supplier, warehouse, [orderLine('10', price)]);
  const empty = stock.newWarehouse();
  for (const one of [order, orderOf(supplier, empty, order.lines)]) {
    expect(await recordsOf(() => purchases.order(one))).toEqual(['rms.audit_log', 'rms.purchase_order_lines', 'rms.purchase_orders']);
  }

  expect(await stock.api.stock(warehouse)).toEqual(before);
  expect(await stock.api.stock(empty), 'nothing has come there yet').toEqual([]);
  await kitchen.recalculate();
  expect(await stock.api.stock(warehouse), 'and after everything was calculated again').toEqual(before);
});

test('with an order or without one the stock is the same to the last digit', async ({ purchases, stock }) => {
  const { meat, oil } = await purchases.goods();
  const deal = await purchases.deal([[meat, '10', '350'], [oil, '3', '250']]);
  const plain = stock.newWarehouse();
  for (const warehouse of [deal.warehouse, plain]) {
    await stock.record('stocktake', documentOf(warehouse, [documentLine(meat, '5', '340')], { happenedAt: minutesAgo(30) }));
  }
  const receipt = await deal.receive([[meat, '9.333', '360.01'], [oil, '1.001', '249.99']]);
  await stock.record('goods_receipt', { id: randomUUID(), warehouseId: plain.id, happenedAt: receipt.happenedAt, lines: receipt.lines });

  expect(await stock.api.stock(deal.warehouse)).toEqual(await stock.api.stock(plain));
});

test('a receipt without an order is marked as an off-agreement purchase, with the prices of today', async ({ kitchen, purchases, stock }) => {
  const { meat, eggs } = await purchases.goods();
  const [warehouse, petr] = [stock.newWarehouse(), await stock.user(PETR)];
  const receipt = documentOf(warehouse, [documentLine(eggs, '30', '12.5'), documentLine(meat, '2', '400')]);
  await stock.record('goods_receipt', receipt, petr);
  await stock.record('stocktake', documentOf(stock.newWarehouse(), [documentLine(meat, '5', '340')]));

  const [first] = await purchases.api.offAgreement();
  const lines = [{ name: eggs.name, unit: 'piece', quantity: '30', price: '12.5' }, { name: meat.name, unit: 'kg', quantity: '2', price: '400' }];
  expect(first, 'a stocktake is no purchase').toEqual({ documentId: receipt.id, happenedAt: receipt.happenedAt, userName: PETR, warehouseName: warehouse.name, lines });

  const corrected = await kitchen.api.sendCorrection('goods_receipt', receipt.id, { id: randomUUID(), version: 1, prices: [{ lineNumber: 2, price: '390' }] }, petr);
  expect(corrected.status).toBe(201);
  const found = (await purchases.api.offAgreement()).filter(({ documentId }) => documentId === receipt.id);
  expect(found, 'once, and not for every version').toMatchObject([{ lines: [{ price: '12.5' }, { price: '390' }] }]);
});

test('an order that waits never leaves the list, of the received ones and of the off-agreement receipts the last hundred stay', async ({ purchases, stock }) => {
  test.setTimeout(180_000);
  const { meat } = await purchases.goods();
  const [supplier, warehouse, olga] = [purchases.supplier(), stock.newWarehouse(), await stock.user(OLGA)];
  const price = await purchases.agree(supplier, meat, '350');
  const orders = Array.from({ length: SHOWN + 1 }, () => orderOf(supplier, warehouse, [orderLine('1', price)]));
  const receipts = orders.map(() => documentOf(warehouse, [documentLine(meat, '1', '1')]));
  const [oldest, second] = orders;
  if (!oldest || !second) throw new Error('There are orders');
  const idsOf = (all: readonly { readonly id: string }[]) => all.map(({ id }) => id);
  const ownOrders = async () => {
    const own = new Set(idsOf(orders));
    return idsOf(await purchases.api.orders()).filter((id) => own.has(id));
  };

  for (const order of orders) await purchases.order(order, olga);
  expect(await ownOrders(), 'somebody still has to receive every one of them').toEqual(idsOf(orders).toReversed());

  for (const order of orders) await purchases.receive(receiptFor(order, [documentLine(meat, '0.5', '350')]), olga);
  expect(await ownOrders(), 'the one that was received first makes room').toEqual(idsOf(orders).slice(1).toReversed());
  expect(await purchases.api.order(oldest), 'and is still there by its id').toMatchObject({ id: oldest.id, state: 'received' });

  await purchases.receive(receiptFor(oldest, [documentLine(meat, '0.5', '350')]), olga);
  const others = idsOf(orders).filter((id) => id !== second.id);
  expect(await ownOrders(), 'the rest of the oldest one has come just now').toEqual(others.toReversed());

  for (const receipt of receipts) await stock.record('goods_receipt', receipt, olga);
  const offAgreement = (await purchases.api.offAgreement()).map(({ documentId }) => documentId);
  expect(offAgreement, 'the last recorded one first').toEqual(idsOf(receipts).slice(1).toReversed());
});

test('a corrected price is no delivery: an old order does not come back into the list with it', async ({ kitchen, purchases, stock }) => {
  test.setTimeout(120_000);
  const { meat } = await purchases.goods();
  const [olga, deal] = [await stock.user(OLGA), await purchases.deal([[meat, '1', '350']])];
  const receipt = await deal.receive([[meat, '1', '350']]);
  const isShown = async () => (await purchases.api.orders()).some(({ id }) => id === deal.body.id);
  expect(await isShown()).toBe(true);
  // A hundred other orders get something after it.
  for (let index = 0; index < SHOWN; index += 1) {
    const order = await purchases.order(orderOf(deal.supplier, deal.warehouse, deal.body.lines), olga);
    await purchases.receive(receiptFor(order, [documentLine(meat, '1', '350')]), olga);
  }
  expect(await isShown(), 'the last hundred are others').toBe(false);

  const corrected = await kitchen.api.sendCorrection('goods_receipt', receipt.id, { id: randomUUID(), version: 1, prices: [{ lineNumber: 1, price: '360' }] }, olga);
  expect(corrected.status).toBe(201);
  expect(await isShown(), 'nothing has been brought today').toBe(false);
  expect(await purchases.api.order(deal.body), 'by its id it is right').toMatchObject({ overpaid: '10' });
});
