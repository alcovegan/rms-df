import { randomUUID } from 'node:crypto';

import { countedAfterOf } from '../../support/counted-items-api.js';
import { readRows } from '../../support/database.js';
import { addRows } from '../../support/old-database.js';
import type { Shop } from '../../support/sales-system.js';
import type { StatusAnswer } from '../../support/status-api.js';
import { type DocumentBody, documentLine, documentOf, itemsOf, type StockItem } from '../../support/stock-api.js';
import { expect, test } from '../../support/stock-counts-system.js';

/** `countedAfter` in the answer to a receipt: the last count of the item that comes after it in this warehouse. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const OPENED = 600;
const CAME = 300;

/** Records a receipt of 1 kg of every item. */
async function receive(shop: Shop, items: readonly StockItem[], minutes = CAME): Promise<{ readonly body: DocumentBody; readonly answer: StatusAnswer }> {
  const { stock } = shop.trade;
  const body = documentOf(shop.warehouse, items.map((item) => documentLine(item, '1', '360')), { happenedAt: shop.iso(minutes) });
  const answer = await stock.record('goods_receipt', body);
  shop.remember(body, 'goods_receipt');
  return { body, answer };
}

/** So many minutes ago, in the order in which they are recorded. `expected`: one of them or nothing. */
const ORDERS: Readonly<Record<string, { readonly counts: readonly number[]; readonly expected: number | null }>> = {
  'no count at all': { counts: [], expected: null },
  'a count before the receipt': { counts: [400], expected: null },
  'a count after it': { counts: [200], expected: 200 },
  'two counts after it, recorded in another order: the last one': { counts: [100, 200], expected: 100 },
  'one before and one after': { counts: [100, 400], expected: 100 },
  'a count at the very same moment was recorded earlier, so the receipt comes after it': { counts: [CAME], expected: null },
};

for (const [name, { counts, expected }] of Object.entries(ORDERS)) {
  test(`${name}: ${expected === null ? 'null' : `${expected} minutes ago`}`, async ({ shop }) => {
    const chicken = await shop.goods();
    await shop.open([[chicken, '4', '350']], OPENED);
    for (const minutes of counts) await shop.count([[chicken, '5']], minutes);

    const { answer } = await receive(shop, [chicken]);

    expect(countedAfterOf(answer)).toEqual({ [chicken.id]: expected === null ? null : shop.iso(expected) });
    await shop.check(name);
  });
}

test('every item for itself, also one in two lines, and a count in another warehouse is not about it', async ({ shop, counts, stock }) => {
  const [chicken, oil, salt] = [await shop.goods(), await shop.goods('l'), await shop.goods()];
  await shop.open([[chicken, '4', '350'], [oil, '2', '100'], [salt, '1', '20']], OPENED);
  await shop.count([[chicken, '4'], [oil, '2']], 200);
  await shop.count([[oil, '1.5']], 100);
  const other = stock.newWarehouse();
  const lines = [documentLine(salt, '1', '20')];
  await stock.record('stocktake', documentOf(other, lines, { happenedAt: shop.iso(OPENED) }));
  const elsewhere = { id: randomUUID(), warehouseId: other.id, happenedAt: shop.iso(100), lines: [{ stockItemId: salt.id, quantity: '1' }] };
  expect((await counts.send(elsewhere, await stock.user())).status).toBe(201);

  const { answer } = await receive(shop, [salt, chicken, oil, chicken]);

  expect(countedAfterOf(answer)).toEqual({ [chicken.id]: shop.iso(200), [oil.id]: shop.iso(100), [salt.id]: null });
  expect(itemsOf(answer), 'the numbers are the stock of now, as before').toEqual(
    expect.arrayContaining([
      expect.objectContaining({ stockItemId: chicken.id, quantity: '4' }),
      expect.objectContaining({ stockItemId: oil.id, quantity: '1.5' }),
      expect.objectContaining({ stockItemId: salt.id, quantity: '2' }),
    ]),
  );
});

for (const [name, before, first] of [['a count was known', [200], 200], ['no count was known', [], null]] as const) {
  test(`a repeat gives the first answer, whatever was counted since: ${name}`, async ({ shop, stock }) => {
    const chicken = await shop.goods();
    await shop.open([[chicken, '4', '350']], OPENED);
    for (const minutes of before) await shop.count([[chicken, '5']], minutes);
    const { body, answer } = await receive(shop, [chicken]);

    await shop.count([[chicken, '7']], 100);
    const again = await stock.api.send('goods_receipt', body, await stock.user());

    expect(again.status).toBe(200);
    expect(countedAfterOf(again)).toEqual({ [chicken.id]: first === null ? null : shop.iso(first) });
    expect(itemsOf(again)).toEqual(itemsOf(answer));
  });
}

test('the same receipt six times at one moment: every answer says the same', async ({ shop, stock }) => {
  const chicken = await shop.goods();
  await shop.open([[chicken, '4', '350']], OPENED);
  await shop.count([[chicken, '5']], 200);
  const [body, user] = [documentOf(shop.warehouse, [documentLine(chicken, '1', '360')], { happenedAt: shop.iso(CAME) }), await stock.user()];

  const answers = await Promise.all(Array.from({ length: 6 }, () => stock.api.send('goods_receipt', body, user)));

  expect(answers.map(({ status }) => status).toSorted((one, other) => one - other)).toEqual([200, 200, 200, 200, 200, 201]);
  for (const answer of answers) expect(countedAfterOf(answer)).toEqual({ [chicken.id]: shop.iso(200) });
});

test('a receipt from before this ticket is repeated: it is the same one, and nobody makes up a count for it', async ({ shop, stock }) => {
  const [chicken, user] = [await shop.goods(), await stock.user()];
  const { container } = stock;
  const body = documentOf(shop.warehouse, [documentLine(chicken, '9.5', '360')], { happenedAt: shop.iso(CAME) });
  // The way the server of ticket 11 wrote it down.
  const balance = { quantity: '9.5', cost: '3420' };
  const answered = { ...balance, stockItemId: chicken.id, lastQuantity: '9.5', lastCost: '3420' };
  addRows(container, 'rms.documents', [{ id: body.id, kind: 'goods_receipt' }]);
  addRows(container, 'rms.document_versions', [
    { id: body.id, document_id: body.id, version: 1, warehouse_id: shop.warehouse.id, author_id: user.id, happened_at: body.happenedAt, recorded_at: body.happenedAt, answered_stock: [answered], is_off_agreement: false },
  ]);
  addRows(container, 'rms.document_lines', [{ document_version_id: body.id, line_number: 1, stock_item_id: chicken.id, quantity: 9.5, price: 360 }]);
  addRows(container, 'rms.stock_balances', [{ warehouse_id: shop.warehouse.id, stock_item_id: chicken.id, quantity: 9.5, cost: 3420, last_quantity: 9.5, last_cost: 3420 }]);
  expect(readRows(container, 'rms.document_versions').filter(({ id }) => id === body.id)).toHaveLength(1);
  shop.remember(body, 'goods_receipt');
  await shop.count([[chicken, '9']], 200);

  const again = await stock.api.send('goods_receipt', body, user);

  expect(again.status, JSON.stringify(again.body)).toBe(200);
  expect(itemsOf(again)).toMatchObject([balance]);
  expect(countedAfterOf(again)[chicken.id] ?? null, 'missing or null').toBeNull();
  await shop.check('and the warehouse goes on');
});
