import { randomUUID } from 'node:crypto';

import { dayAfter } from '../../support/kitchen-api.js';
import { type AgreedPriceBody, type OrderBody, orderLine, orderOf, priceOf, type ReceiptBody, receiptFor } from '../../support/purchases-api.js';
import { expect, type Purchases, test } from '../../support/purchases-system.js';
import type { StatusAnswer } from '../../support/status-api.js';
import { documentLine, itemsOf, type Named } from '../../support/stock-api.js';
import { PETR } from '../../support/stock-system.js';

/** A phone that is not sure sends the same thing again, and two people do something at the same moment. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const CREATED = 201;
const REPEATED = 200;
const DIFFERENT = { status: 409, body: { error: 'recorded_differently' } };

function said({ status, body }: StatusAnswer): { status: number; body: unknown } {
  return { status, body };
}

function sorted(answers: readonly StatusAnswer[]): number[] {
  return answers.map(({ status }) => status).toSorted((one, other) => one - other);
}

async function entriesAbout(purchases: Purchases, { name }: Named): Promise<number> {
  return (await purchases.stock.api.wholeAuditLog()).filter((entry) => JSON.stringify(entry['supplier'] ?? null).includes(name)).length;
}

test('a price and an order that are sent several times count once, whatever way they are written', async ({ purchases, stock }) => {
  const [supplier, { meat }, user] = [purchases.supplier(), await purchases.goods(), await stock.user()];
  const price = priceOf(supplier, meat, '350.5');
  const { id, ...rest } = price;
  expect((await purchases.api.sendPrice(price, user)).status).toBe(CREATED);
  for (const again of [price, { ...rest, id }, { ...price, price: '350.50' }]) {
    expect(await purchases.api.sendPrice(again, user)).toMatchObject({ status: REPEATED, body: { id } });
  }
  const order = orderOf(supplier, stock.newWarehouse(), [orderLine('9.5', price)]);
  const { lines, ...about } = order;
  expect((await purchases.api.sendOrder(order, user)).status).toBe(CREATED);
  for (const again of [order, { lines, ...about }, { ...order, lines: [orderLine('9.500', price)] }]) {
    expect(await purchases.api.sendOrder(again, user)).toMatchObject({ status: REPEATED, body: { id: order.id } });
  }

  expect((await purchases.api.supplier(supplier)).prices).toHaveLength(1);
  expect((await purchases.api.orders()).filter((one) => one.id === order.id)).toHaveLength(1);
  expect(await entriesAbout(purchases, supplier), 'one entry of the journal for each').toBe(2);
});

test('the same price or order six times at the same moment is recorded by exactly one of them', async ({ purchases, stock }) => {
  const [{ meat }, user] = [await purchases.goods(), await stock.user()];
  const once = [REPEATED, REPEATED, REPEATED, REPEATED, REPEATED, CREATED];
  // Several times: a race does not always happen.
  for (let round = 1; round <= 3; round += 1) {
    const supplier = purchases.supplier();
    const price = priceOf(supplier, meat, '350');
    expect(sorted(await Promise.all(Array.from({ length: 6 }, () => purchases.api.sendPrice(price, user))))).toEqual(once);
    const order = orderOf(supplier, stock.newWarehouse(), [orderLine('10', price)]);
    expect(sorted(await Promise.all(Array.from({ length: 6 }, () => purchases.api.sendOrder(order, user))))).toEqual(once);
    expect(await entriesAbout(purchases, supplier)).toBe(2);
  }
});

test('the same id with another content is refused whatever the difference is, and the first content stays', async ({ purchases, stock }) => {
  const [{ meat, eggs }, supplier, user, petr] = [await purchases.goods(), purchases.supplier(), await stock.user(), await stock.user(PETR)];
  const price = await purchases.agree(supplier, meat, '350', { validTo: '2099-12-31' });
  const prices: Record<string, AgreedPriceBody> = {
    price: { ...price, price: '350.01' },
    supplier: { ...price, supplierId: purchases.supplier().id },
    item: { ...price, stockItemId: eggs.id },
    'first day': { ...price, validFrom: dayAfter(price.validFrom, 1) },
    'last day': { ...price, validTo: '2099-12-30' },
    'no last day': { ...price, validTo: null },
  };
  for (const [what, body] of Object.entries(prices)) expect.soft(said(await purchases.api.sendPrice(body, user)), what).toEqual(DIFFERENT);
  expect.soft(said(await purchases.api.sendPrice(price, petr)), 'another person').toEqual(DIFFERENT);

  const [ofEggs, warehouse] = [await purchases.agree(supplier, eggs, '12'), stock.newWarehouse()];
  const order = await purchases.order(orderOf(supplier, warehouse, [orderLine('10', price), orderLine('30', ofEggs)]));
  const before = await purchases.api.order(order);
  const [ofMeat] = order.lines;
  if (!ofMeat) throw new Error('The order has two lines');
  const orders: Record<string, OrderBody> = {
    quantity: { ...order, lines: [{ ...ofMeat, quantity: '10.001' }, orderLine('30', ofEggs)] },
    'one line less': { ...order, lines: [ofMeat] },
    warehouse: { ...order, warehouseId: stock.newWarehouse().id },
  };
  for (const [what, body] of Object.entries(orders)) expect.soft(said(await purchases.api.sendOrder(body, user)), what).toEqual(DIFFERENT);
  expect.soft(said(await purchases.api.sendOrder(order, petr)), 'another person').toEqual(DIFFERENT);

  // Somebody has seen another price than the one that this order was made at.
  const dearer = await purchases.agree(supplier, meat, '360');
  const seen = { ...order, lines: [orderLine('10', dearer), orderLine('30', ofEggs)] };
  expect(said(await purchases.api.sendOrder(seen, user)), 'another price').toEqual(DIFFERENT);
  expect(await purchases.api.order(order)).toEqual(before);
  expect((await purchases.api.sendOrder(order, user)).status, 'the first content again').toBe(REPEATED);
});

test('a receipt sent again has to name the same order', async ({ purchases, stock }) => {
  const { meat } = await purchases.goods();
  const [deal, user] = [await purchases.deal([[meat, '10', '350']]), await stock.user()];
  const [line] = deal.body.lines;
  if (!line) throw new Error('The order has a line');
  const twin = await purchases.order({ ...deal.body, id: randomUUID() });
  const receipt = await deal.receive([[meat, '9.5', '360']]);
  const { purchaseOrderId, ...withoutOrder } = receipt;
  const off = await purchases.receive({ ...withoutOrder, id: randomUUID() });

  expect((await purchases.api.sendReceipt({ purchaseOrderId, ...withoutOrder }, user)).status).toBe(REPEATED);
  expect((await purchases.api.sendReceipt(off, user)).status).toBe(REPEATED);
  const others: Record<string, ReceiptBody> = {
    'without the order': withoutOrder,
    'with another order': { ...receipt, purchaseOrderId: twin.id },
    'with an order that was not named': { ...off, purchaseOrderId: twin.id },
  };
  for (const [what, body] of Object.entries(others)) expect.soft(said(await purchases.api.sendReceipt(body, user)), what).toEqual(DIFFERENT);

  await deal.check('it was received once');
  expect(await purchases.api.order(twin)).toMatchObject({ state: 'waiting' });
  expect(await stock.onlyRow(deal.warehouse)).toMatchObject({ quantity: '19' });
});

test('the same receipt of an order at the same moment counts once, different ones all count', async ({ purchases, stock }) => {
  const { meat } = await purchases.goods();
  const [deal, user] = [await purchases.deal([[meat, '10', '350']]), await stock.user()];
  const same = receiptFor(deal.body, [documentLine(meat, '1', '360')]);
  const answers = await Promise.all(Array.from({ length: 6 }, () => purchases.api.sendReceipt(same, user)));
  expect(sorted(answers)).toEqual([REPEATED, REPEATED, REPEATED, REPEATED, REPEATED, CREATED]);
  for (const answer of answers) expect(itemsOf(answer)).toMatchObject([{ quantity: '1', cost: '360' }]);
  deal.remember(same);

  const others = ['361', '362', '361'].map((price, index) =>
    receiptFor(deal.body, [documentLine(meat, '2', price)], { happenedAt: new Date(Date.parse(same.happenedAt) + index + 1).toISOString() }),
  );
  expect(sorted(await Promise.all(others.map((body) => purchases.api.sendReceipt(body, user))))).toEqual([CREATED, CREATED, CREATED]);
  for (const body of others) deal.remember(body);
  // 1 x 10 + 4 x 11 + 2 x 12 = 78
  expect((await deal.check('everything has come')).overpaid).toBe('78');
});

test('an order at the very moment when the price changes: at the price that was seen, or not at all', async ({ purchases, stock }) => {
  const [{ meat }, warehouse, user] = [await purchases.goods(), stock.newWarehouse(), await stock.user()];
  for (let round = 1; round <= 5; round += 1) {
    const supplier = purchases.supplier();
    const order = orderOf(supplier, warehouse, [orderLine('10', await purchases.agree(supplier, meat, '350'))]);
    const [answer] = await Promise.all([purchases.api.sendOrder(order, user), purchases.agree(supplier, meat, '365')]);
    if (answer.status === CREATED) expect(await purchases.api.order(order)).toMatchObject({ lines: [{ agreedPrice: '350' }] });
    else expect(said(answer)).toEqual({ status: 409, body: { error: 'agreed_price_changed' } });
  }
});
