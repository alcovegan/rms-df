import { randomUUID } from 'node:crypto';

import { query } from '../../support/database.js';
import { mappingOf } from '../../support/json.js';
import { take } from '../../support/kitchen-api.js';
import type { Named, StockItem } from '../../support/stock-api.js';
import { counted, countOf } from '../../support/stock-counts-api.js';
import { expect, NO_OPENING_BALANCE, NOT_FOUND, said, test, WRONG } from '../../support/stock-counts-system.js';

/** What the server tells somebody who is about to count: what there is to be counted, and nothing that the books say. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

/** Exactly these fields. A quantity, a price, a mark or an earlier count beside them would be seen here. */
function row({ id, name, unit }: StockItem, kind: 'goods' | 'preparation') {
  return { stockItemId: id, name, unit, kind };
}

function byName<T extends { readonly name: string }>(rows: readonly T[]): T[] {
  return rows.toSorted((one, other) => one.name.localeCompare(other.name, 'ru'));
}

test('the sheet names everything that a document has touched, by name, and says nothing else', async ({ counts, shop, stock, trade }) => {
  const [plenty, sold, lacking, empty, found] = [await shop.goods(), await shop.goods('l'), await shop.goods('piece'), await shop.goods(), await shop.goods()];
  const sauce = await shop.preparation();
  const never = await shop.goods();
  await shop.open([[plenty, '900', '1'], [sold, '1', '10'], [lacking, '1', '10'], [empty, '0', '5'], [found, '7', '3']], 300);
  await shop.cook(await trade.kitchen.recipe(sauce, '1', [take(plenty, '1')]), '1', 250);
  const dish = await shop.dish([take(sold, '1'), take(lacking, '3'), take(never, '1')]);
  await shop.sell(shop.shift([shop.receipt(200, shop.line(dish, '1'))]));
  await shop.count([[found, '2']], 100);
  expect(await shop.readStock(), 'the books have all kinds of figures').toMatchObject({
    [sold.id]: { quantity: '0' },
    [lacking.id]: { quantity: '-2' },
    [empty.id]: { quantity: '0' },
    [found.id]: { quantity: '2' },
  });

  const answer = await counts.sheet(shop.warehouse);

  // The till has sold the last one, but no document has ever touched it.
  const goods = [plenty, sold, lacking, empty, found].map((item) => row(item, 'goods'));
  expect(said(answer)).toEqual({ status: 200, body: { items: byName([...goods, row(sauce, 'preparation')]) } });
  expect((await counts.sheet(stock.newWarehouse())).body, 'nothing has happened there').toEqual({ items: [] });
});

/** Names that end with a number, so that their order says nothing about anything else. */
async function numbered(items: readonly StockItem[], container: string): Promise<StockItem[]> {
  const key = randomUUID().slice(0, 8);
  return items.map((item, index) => {
    const name = `Проба ${key} ${'абвгд'[index]}`;
    query(container, `update rms.stock_items set name = '${name}' where id = '${item.id}'`);
    return { ...item, name };
  });
}

test('neither the order nor the content of the sheet tells which item has more, less or nothing', async ({ counts, shop, stock }) => {
  const items = await numbered([await shop.goods(), await shop.goods(), await shop.goods(), await shop.goods()], stock.container);
  const [first, second, third, last] = items as [StockItem, StockItem, StockItem, StockItem];
  // The more there is the later it stands, and they came in no order at all.
  await shop.receive([[third, '30', '3']], 300);
  await shop.receive([[last, '40', '1'], [first, '10', '4']], 250);
  await shop.receive([[second, '20', '2']], 200);
  const before = said(await counts.sheet(shop.warehouse));
  expect(before.body).toEqual({ items: items.map((item) => row(item, 'goods')) });

  await shop.count([[first, '500'], [second, '0'], [last, '1']], 100);
  await shop.receive([[third, '900', '3']], 50);

  expect(said(await counts.sheet(shop.warehouse)), 'whatever the books say now, it is the same sheet').toEqual(before);
});

test('an unknown warehouse has no sheet, and what is no id is wrong', async ({ counts }) => {
  expect(said(await counts.sheet({ id: randomUUID() }))).toEqual(NOT_FOUND);
  expect(said(await counts.sheet({ id: 'склад' }))).toEqual(WRONG);
});

test('a refusal says only what kind it is: neither a figure nor which item it is about', async ({ counts, shop, stock }) => {
  const [oil, strange] = [await shop.goods('l'), await shop.goods()];
  await shop.receive([[oil, '4.137', '761.83']], 100);
  const user = await stock.user();
  const good = countOf(shop.warehouse, [counted(oil, '3')]);
  const unknown: Named = { id: randomUUID(), name: 'unknown' };

  // `toEqual` on the whole body: anything beside `error` would be seen.
  expect(said(await counts.send({ ...good, lines: [counted(oil, '3'), counted(strange, '1')] }, user))).toEqual(NO_OPENING_BALANCE);
  expect(said(await counts.send({ ...good, lines: [counted(oil, '3'), counted(unknown, '1')] }, user))).toEqual(NOT_FOUND);
  expect(said(await counts.send({ ...good, lines: [counted(oil, '3.0005')] }, user))).toEqual(WRONG);
  expect(said(await counts.send({ ...good, lines: [counted(oil, '3'), counted(oil, '4')] }, user))).toEqual(WRONG);
  // Nobody has learned anything from them, and the count itself is told everything.
  const answer = await counts.send(good, user);
  expect(answer.status).toBe(201);
  expect(JSON.stringify(mappingOf(answer.body)), 'now the figure may be known').toContain('4.137');
});

test('a very strange quantity is recorded like any other one: a doubt would tell the figure', async ({ counts, shop, stock }) => {
  const oil = await shop.goods('l');
  await shop.receive([[oil, '4.137', '761.83']], 100);
  for (const quantity of ['999999.999', '0', '0.001']) {
    expect((await counts.send(countOf(shop.warehouse, [counted(oil, quantity)]), await stock.user())).status, quantity).toBe(201);
  }
});
