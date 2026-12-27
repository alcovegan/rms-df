import { randomUUID } from 'node:crypto';

import { askCountedItems, type CountedItem, countedItemsAddress, countedItemsOf } from '../../support/counted-items-api.js';
import { databaseClock } from '../../support/database.js';
import { recipeOf, take } from '../../support/kitchen-api.js';
import { answerText } from '../../support/kitchen-system.js';
import { counted, countOf } from '../../support/stock-counts-api.js';
import { expect, NOT_FOUND, said, test, WRONG } from '../../support/stock-counts-system.js';

/** What the hints of the form live on: when, and never how much. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const OPENED = 600;

function sorted(...items: readonly CountedItem[]): CountedItem[] {
  return items.toSorted((one, other) => (one.stockItemId < other.stockItemId ? -1 : 1));
}

test('every item with an opening balance or a count, and none that was only received or cooked', async ({ shop, stock, trade }) => {
  const [opened, both, onlyCounted, received, sauce] = [await shop.goods(), await shop.goods('l'), await shop.goods('piece'), await shop.goods(), await shop.preparation()];
  await shop.open([[opened, '4', '350'], [both, '3', '100']], OPENED);
  await shop.receive([[onlyCounted, '30', '12'], [received, '5', '45']], 500);
  const recipe = await trade.kitchen.record(recipeOf(sauce, '1', [take(received, '1')]));
  await shop.cook(recipe, '1', 450);
  await shop.count([[both, '2'], [onlyCounted, '29']], 300);

  expect(await askCountedItems(stock.api, shop.warehouse)).toEqual(
    sorted(
      { stockItemId: opened.id, openedAt: shop.iso(OPENED), lastCountedAt: null },
      { stockItemId: both.id, openedAt: shop.iso(OPENED), lastCountedAt: shop.iso(300) },
      { stockItemId: onlyCounted.id, openedAt: null, lastCountedAt: shop.iso(300) },
    ),
  );

  await shop.count([[sauce, '1']], 200);
  expect(await askCountedItems(stock.api, shop.warehouse), 'a preparation can be counted too').toContainEqual({ stockItemId: sauce.id, openedAt: null, lastCountedAt: shop.iso(200) });
});

test('the last count is the one that happened last, and not the one that was recorded last', async ({ shop, stock }) => {
  const chicken = await shop.goods();
  await shop.open([[chicken, '4', '350']], OPENED);
  await shop.count([[chicken, '3']], 100);
  await shop.count([[chicken, '3.5']], 300);

  expect(await askCountedItems(stock.api, shop.warehouse)).toEqual([{ stockItemId: chicken.id, openedAt: shop.iso(OPENED), lastCountedAt: shop.iso(100) }]);
});

test('every warehouse for itself, and a corrected opening balance stays where it was', async ({ shop, stock }) => {
  const chicken = await shop.goods();
  const other = stock.newWarehouse();
  const opening = await shop.open([[chicken, '4', '350']], OPENED);
  await shop.correct('stocktake', opening, { 1: '340' });
  expect(await askCountedItems(stock.api, other), 'nothing has happened here').toEqual([]);

  await shop.count([[chicken, '4']], 300);

  expect(await askCountedItems(stock.api, other), 'and still nothing').toEqual([]);
  expect(await askCountedItems(stock.api, shop.warehouse)).toEqual([{ stockItemId: chicken.id, openedAt: shop.iso(OPENED), lastCountedAt: shop.iso(300) }]);
});

test('no quantity, cost or price is in the answer: whoever counts next must not learn it from here', async ({ counts, shop, stock }) => {
  const chicken = await shop.goods();
  await shop.open([[chicken, '4.137', '761.83']], OPENED);
  const answer = await counts.send(countOf(shop.warehouse, [counted(chicken, '13.731')], { happenedAt: shop.iso(300) }), await stock.user());
  expect(answer.status, answerText(answer)).toBe(201);

  const { status, body } = await stock.api.ask(countedItemsAddress(shop.warehouse));

  expect(status).toBe(200);
  // 13.731 - 4.137 = 9.594
  expect(JSON.stringify(body)).not.toMatch(/4[.,]137|13[.,]731|9[.,]594|761[.,]83|quantity|cost|price|counted"/i);
  // Reads only what the contract names and throws at anything else.
  expect(await askCountedItems(stock.api, shop.warehouse)).toHaveLength(1);
});

test('it says what time it is, by the clock of the database and not by that of the server', async ({ shop, stock }) => {
  // The clock of the server is three hours fast.
  const before = databaseClock(stock.container);
  const { now, items } = countedItemsOf(await stock.api.ask(countedItemsAddress(shop.warehouse)));
  const after = databaseClock(stock.container);

  expect(now).toBeGreaterThanOrEqual(before - 1);
  expect(now).toBeLessThanOrEqual(after + 1);
  expect(items, 'nothing has happened here').toEqual([]);
});

test('a warehouse that nobody knows is not found, and something that is no id is a mistake', async ({ stock }) => {
  expect(said(await stock.api.ask(countedItemsAddress({ id: randomUUID() })))).toEqual(NOT_FOUND);
  expect(said(await stock.api.ask(countedItemsAddress({ id: '1' })))).toEqual(WRONG);
});
