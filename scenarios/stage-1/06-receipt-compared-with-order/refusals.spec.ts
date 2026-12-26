import { randomUUID } from 'node:crypto';

import { changedTables, countRows, query } from '../../support/database.js';
import { orderLine, orderOf, priceOf, receiptFor } from '../../support/purchases-api.js';
import { expect, test } from '../../support/purchases-system.js';
import type { StatusAnswer } from '../../support/status-api.js';
import { documentLine, documentOf, minutesAgo } from '../../support/stock-api.js';
import { ANNA, OLGA, PETR } from '../../support/stock-system.js';

/** Every refusal stands next to the nearest thing that is allowed. After a refusal nothing is left behind. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const MOST_LINES = 200;
const UNKNOWN = { id: randomUUID(), name: 'unknown' };

function refusal(status: number, error: string): { status: number; body: unknown } {
  return { status, body: { error } };
}
const WRONG = refusal(400, 'invalid_request');
const NOT_FOUND = refusal(404, 'not_found');
const USER_UNKNOWN = refusal(401, 'user_unknown');
const NOT_GOODS = refusal(409, 'not_goods');

function said({ status, body }: StatusAnswer): { status: number; body: unknown } {
  return { status, body };
}

test('an agreed price: wrong numbers, days and ids are refused, and the same one without the mistake is recorded', async ({ kitchen, purchases, stock }) => {
  const [supplier, { meat }, sauce, user] = [purchases.supplier(), await purchases.goods(), await kitchen.preparation(), await stock.user()];
  const good = priceOf(supplier, meat, '350', { validFrom: '2026-02-28', validTo: '2026-02-28' });
  const wrong: Record<string, unknown> = {
    'for nothing': { ...good, price: '0' },
    'for nothing, with kopecks': { ...good, price: '0.00' },
    'less than nothing': { ...good, price: '-1' },
    'a tenth of a kopeck': { ...good, price: '350.005' },
    'ten million': { ...good, price: '10000000' },
    'a comma': { ...good, price: '350,5' },
    'a price that is not a text': { ...good, price: 350 },
    'no price': { ...good, price: undefined },
    'a day that does not exist': { ...good, validFrom: '2026-02-29', validTo: null },
    'a last day that does not exist': { ...good, validTo: '2026-02-30' },
    'a moment and not a day': { ...good, validFrom: '2026-02-28T00:00:00Z' },
    'no first day': { ...good, validFrom: undefined },
    'it ends before it begins': { ...good, validTo: '2026-02-27' },
    'an id that is not a UUID': { ...good, id: '1' },
    'no id': { ...good, id: undefined },
    'a supplier that is not a UUID': { ...good, supplierId: 'ферма' },
    'no supplier': { ...good, supplierId: undefined },
    'no item': { ...good, stockItemId: undefined },
    'nothing at all': [],
  };
  await kitchen.expectNoTrace(async () => {
    for (const [what, body] of Object.entries(wrong)) expect.soft(said(await purchases.api.sendPrice(body, user)), what).toEqual(WRONG);
    expect.soft(said(await purchases.api.sendPrice({ ...good, supplierId: UNKNOWN.id }, user)), 'an unknown supplier').toEqual(NOT_FOUND);
    expect.soft(said(await purchases.api.sendPrice({ ...good, stockItemId: UNKNOWN.id }, user)), 'an unknown item').toEqual(NOT_FOUND);
    expect.soft(said(await purchases.api.sendPrice({ ...good, stockItemId: sauce.id }, user)), 'the kitchen makes it').toEqual(NOT_GOODS);
    for (const nobody of [undefined, UNKNOWN, { id: 'anna' }]) expect.soft(said(await purchases.api.sendPrice(good, nobody))).toEqual(USER_UNKNOWN);
  });

  expect(await purchases.api.sendPrice(good, user), 'one day, and the id of all the refused ones').toMatchObject({ status: 201, body: { id: good.id } });
  for (const [price, name] of [['0.01', ANNA], ['9999999.99', PETR], ['350.5', OLGA]] as const) {
    await purchases.agree(supplier, meat, price, {}, await stock.user(name));
  }
});

test('an order: wrong lines, quantities and ids are refused, and the same one without the mistake is recorded', async ({ kitchen, purchases, stock }) => {
  test.setTimeout(120_000);
  const [supplier, { meat }, user] = [purchases.supplier(), await purchases.goods(), await stock.user()];
  const price = await purchases.agree(supplier, meat, '350');
  const good = orderOf(supplier, stock.newWarehouse(), [orderLine('10', price)]);
  const withLine = (change: Record<string, unknown>) => ({ ...good, lines: [{ ...good.lines[0], ...change }] });
  const manyGoods = await kitchen.manyGoods(MOST_LINES + 1);
  const many = [];
  for (const item of manyGoods) many.push(orderLine('1', await purchases.agree(supplier, item, '1', {}, user)));

  const wrong: Record<string, unknown> = {
    'nothing of it': withLine({ quantity: '0' }),
    'less than nothing': withLine({ quantity: '-1' }),
    'four decimal places': withLine({ quantity: '1.0005' }),
    'a million': withLine({ quantity: '1000000' }),
    'a comma': withLine({ quantity: '9,5' }),
    'a quantity that is not a text': withLine({ quantity: 10 }),
    'no quantity': withLine({ quantity: undefined }),
    'nobody has seen the price': withLine({ agreedPriceId: undefined }),
    'a price that is not a UUID': withLine({ agreedPriceId: '350' }),
    'no item': withLine({ stockItemId: undefined }),
    'no lines': { ...good, lines: [] },
    'too many lines': { ...good, lines: many },
    'one item twice': { ...good, lines: [orderLine('1', price), orderLine('2', price)] },
    'an id that is not a UUID': { ...good, id: '1' },
    'no id': { ...good, id: undefined },
    'no supplier': { ...good, supplierId: undefined },
    'no warehouse': { ...good, warehouseId: undefined },
    'nothing at all': [],
  };
  await kitchen.expectNoTrace(async () => {
    for (const [what, body] of Object.entries(wrong)) expect.soft(said(await purchases.api.sendOrder(body, user)), what).toEqual(WRONG);
    const unknown = { 'an unknown supplier': { ...good, supplierId: UNKNOWN.id }, 'an unknown warehouse': { ...good, warehouseId: UNKNOWN.id }, 'an unknown item': withLine({ stockItemId: UNKNOWN.id }) };
    for (const [what, body] of Object.entries(unknown)) expect.soft(said(await purchases.api.sendOrder(body, user)), what).toEqual(NOT_FOUND);
    for (const nobody of [undefined, UNKNOWN, { id: 'anna' }]) expect.soft(said(await purchases.api.sendOrder(good, nobody))).toEqual(USER_UNKNOWN);
  });

  await purchases.order(good);
  for (const quantity of ['0.001', '999999.999']) await purchases.order({ ...good, id: randomUUID(), lines: [orderLine(quantity, price)] });
  const largest = await purchases.order({ ...good, id: randomUUID(), lines: many.slice(1) });
  expect((await purchases.api.order(largest)).lines.map(({ stockItemId }) => stockItemId), 'two hundred lines in their order').toEqual(largest.lines.map(({ stockItemId }) => stockItemId));
});

test('an order that nobody knows is not found, and what is no id is wrong', async ({ stock }) => {
  expect(said(await stock.api.ask(`/api/purchase-orders/${UNKNOWN.id}`))).toEqual(NOT_FOUND);
  expect(said(await stock.api.ask('/api/purchase-orders/1'))).toEqual(WRONG);
});

test('a receipt takes only an order of its own warehouse', async ({ kitchen, purchases, stock }) => {
  const { meat } = await purchases.goods();
  const deal = await purchases.deal([[meat, '10', '350']]);
  const user = await stock.user();
  const good = receiptFor(deal.body, [documentLine(meat, '9.5', '360')]);
  const other = stock.newWarehouse();

  await kitchen.expectNoTrace(async () => {
    expect(said(await purchases.api.sendReceipt({ ...good, purchaseOrderId: UNKNOWN.id }, user))).toEqual(NOT_FOUND);
    expect(said(await purchases.api.sendReceipt({ ...good, purchaseOrderId: 'заказ' }, user))).toEqual(WRONG);
    expect(said(await purchases.api.sendReceipt({ ...good, warehouseId: other.id }, user))).toEqual(refusal(409, 'order_of_another_warehouse'));
  });
  expect(await purchases.api.order(deal.body)).toMatchObject({ state: 'waiting' });
  expect(await stock.api.stock(other)).toEqual([]);

  deal.remember(await purchases.receive(good));
  await deal.check('the refused receipt with the right order');
});

test('what nobody knows is not found, also if the moment of the receipt is wrong', async ({ kitchen, purchases, stock }) => {
  const { meat } = await purchases.goods();
  const [deal, user] = [await purchases.deal([[meat, '10', '350']]), await stock.user()];
  const late = receiptFor(deal.body, [documentLine(meat, '1', '350')], { happenedAt: minutesAgo(-10) });
  const unknown = { order: { ...late, purchaseOrderId: UNKNOWN.id }, item: { ...late, lines: [documentLine(UNKNOWN, '1', '350')] }, warehouse: { ...late, warehouseId: UNKNOWN.id } };
  await kitchen.expectNoTrace(async () => {
    for (const [what, body] of Object.entries(unknown)) expect.soft(said(await purchases.api.sendReceipt(body, user)), `an unknown ${what}`).toEqual(NOT_FOUND);
    expect(said(await purchases.api.sendReceipt(late, user)), 'everything is known, only the moment is wrong').toEqual(WRONG);
  });
});

test('the refusals of a receipt are the same with an order, and the order goes on waiting', async ({ kitchen, purchases, stock }) => {
  const { meat } = await purchases.goods();
  const [deal, user] = [await purchases.deal([[meat, '10', '350']]), await stock.user()];
  await stock.record('stocktake', documentOf(deal.warehouse, [documentLine(meat, '5', '340')], { happenedAt: minutesAgo(5) }));
  await kitchen.expectNoTrace(async () => {
    const early = receiptFor(deal.body, [documentLine(meat, '9.5', '360')], { happenedAt: minutesAgo(30) });
    expect(said(await purchases.api.sendReceipt(early, user))).toEqual(refusal(409, 'before_first_stocktake'));
    expect(said(await purchases.api.sendReceipt(receiptFor(deal.body, []), user))).toEqual(WRONG);
  });
  expect(await purchases.api.order(deal.body)).toMatchObject({ state: 'waiting', receipts: [] });
});

test('if the database refuses any part of a price, an order or its receipt, nothing of it is kept, and it can be sent again', async ({ kitchen, purchases, stock }) => {
  test.setTimeout(120_000);
  const { container } = stock;
  const [{ meat }, supplier, user] = [await purchases.goods(), purchases.supplier(), await stock.user()];
  const price = await purchases.agree(supplier, meat, '350');
  const warehouse = stock.newWarehouse();
  const newOrder = () => orderOf(supplier, warehouse, [orderLine('10', price)]);
  const kinds = {
    'a price': async () => {
      const body = priceOf(purchases.supplier(), meat, '350');
      return () => purchases.api.sendPrice(body, user);
    },
    'an order': async () => {
      const body = newOrder();
      return () => purchases.api.sendOrder(body, user);
    },
    'a receipt': async () => {
      const body = receiptFor(await purchases.order(newOrder()), [documentLine(meat, '1', '360')]);
      return () => purchases.api.sendReceipt(body, user);
    },
  };

  for (const [what, prepare] of Object.entries(kinds)) {
    // The first receipt also makes the balance, and later ones only change it.
    if (what === 'a receipt') await (await prepare())();
    const send = await prepare();
    const rows = countRows(container);
    expect((await send()).status, what).toBe(201);
    const tables = changedTables(rows, countRows(container));
    expect(tables.length, `${what} and its entry of the journal`).toBeGreaterThanOrEqual(2);
    for (const table of tables) {
      const next = await prepare();
      query(
        container,
        `create schema scenario_refusal; create function scenario_refusal.refuse() returns trigger language plpgsql as
         $$ begin raise exception 'the disk of the scenario is full' using errcode = '53100'; end $$;
         create trigger scenario_refusal before insert or update on ${table} for each row execute function scenario_refusal.refuse();`,
      );
      try {
        await kitchen.expectNoTrace(async () => {
          expect((await next()).status, `${what} without ${table}`).toBeGreaterThanOrEqual(500);
        });
      } finally {
        query(container, 'drop schema if exists scenario_refusal cascade');
      }
      expect((await next()).status, `${what} after ${table} is repaired`).toBe(201);
    }
  }
});
