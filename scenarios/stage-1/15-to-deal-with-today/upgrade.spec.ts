import { readRows, type Row } from '../../support/database.js';
import { connectTill } from '../../support/exchange.js';
import { allowStarts } from '../../support/fixtures.js';
import { waitPastMidnight } from '../../support/morning-system.js';
import { addRows, copyRows, prepareOldDatabase } from '../../support/old-database.js';
import { DEFAULT_POINT_OF_SALE, PIZZA_WAREHOUSE } from '../../support/sales-system.js';
import { ShortagesApi } from '../../support/shortages-api.js';
import { said } from '../../support/stock-counts-system.js';
import { ANNA, CHICKEN, CREAM, OLGA, StockSystem } from '../../support/stock-system.js';
import { createProjectName, findFreePorts } from '../../support/system.js';
import { riseReviewOf, ToDealWithApi } from '../../support/to-deal-with-api.js';
import { expect, test } from '../../support/to-deal-with-system.js';

/** A database as ticket 14 has left it, with receipts from before anybody could review their prices. */
test.describe.configure({ mode: 'default', timeout: 90_000 });

/** Ticket 14 has added none to those of ticket 11. */
const MIGRATIONS_OF_TICKET_14 = 12;
const FIXED_ID = /^019b7000-/;
/** A table before those that refer to it. */
const GROUP_TABLES = ['legal_entities', 'brands', 'venues', 'venue_brands', 'warehouses', 'users', 'stock_items', 'dishes', 'dish_prices', 'points_of_sale', 'dish_matches', 'recipes', 'recipe_ingredients', 'suppliers', 'agreed_prices'].map((name) => `rms.${name}`);
const PIZZA_VENUE = 'Пицца на Речной';
const DAY_MS = 24 * 3_600_000;

const id = (number: number) => `01990000-0000-4000-8000-0000000015${number}`;
const [OPENING, FIRST, SECOND, REVIEW] = [id(11), id(12), id(13), id(14)];

function isOfGroup(row: Row): boolean {
  const own = row['id'] ?? row['recipe_id'] ?? row['dish_id'] ?? row['venue_id'];
  return FIXED_ID.test(String(own)) || own === DEFAULT_POINT_OF_SALE;
}

const daysAgo = (days: number) => new Date(Math.floor(Date.now() / 1000) * 1000 - days * DAY_MS).toISOString();

/** Chicken for 340 and then for 386, and cream that has gone below zero. A shortage review of then is in the journal. */
function writeOldReceipts(container: string): void {
  const [warehouse] = readRows(container, 'rms.warehouses').filter(({ name }) => name === PIZZA_WAREHOUSE);
  const [author] = readRows(container, 'rms.users').filter(({ name }) => name === ANNA);
  const items = new Map(readRows(container, 'rms.stock_items').map((row) => [row['name'], row['id']]));
  const [chicken, cream] = [items.get(CHICKEN), items.get(CREAM)];
  const documents = [
    [OPENING, 'stocktake', daysAgo(40), [[cream, 1, 200]]],
    [FIRST, 'goods_receipt', daysAgo(20), [[chicken, 10, 340]]],
    [SECOND, 'goods_receipt', daysAgo(5), [[chicken, 38, 386]]],
  ] as const;
  for (const [document, kind, happenedAt, lines] of documents) {
    addRows(container, 'rms.documents', [{ id: document, kind }]);
    addRows(container, 'rms.document_versions', [
      { id: document, document_id: document, version: 1, warehouse_id: warehouse?.['id'], author_id: author?.['id'], answered_stock: [], happened_at: happenedAt, recorded_at: happenedAt, is_off_agreement: false },
    ]);
    addRows(container, 'rms.document_lines', lines.map(([item, quantity, price], index) => ({ document_version_id: document, line_number: index + 1, stock_item_id: item, quantity, price })));
  }
  addRows(container, 'rms.stock_balances', [
    { warehouse_id: warehouse?.['id'], stock_item_id: chicken, quantity: 48, cost: 18068, last_quantity: null, last_cost: null },
    { warehouse_id: warehouse?.['id'], stock_item_id: cream, quantity: -0.5, cost: -100, last_quantity: 1, last_cost: 200 },
  ]);
  addRows(container, 'rms.shortage_reviews', [{ id: REVIEW, author_id: author?.['id'] }]);
  addRows(container, 'rms.audit_log', [{ user_id: author?.['id'], action: 'shortage_reviewed', document_id: null, content: { shortageReviewId: REVIEW, lines: [] } }]);
}

test('a database of ticket 14 tells at once what has become dearer and what is below zero, and the rise can be reviewed', async ({ checkout, launch, stock }) => {
  allowStarts(1);
  await waitPastMidnight();
  expect(stock.system.hasExited).toBe(false); // it has installed the packages of the checkout
  const [project, ports] = [createProjectName(), await findFreePorts()];
  await prepareOldDatabase({
    directory: checkout.directory,
    project,
    port: ports.database,
    migrations: MIGRATIONS_OF_TICKET_14,
    fill: (container) => {
      for (const table of GROUP_TABLES) copyRows(stock.container, container, table, isOfGroup);
      writeOldReceipts(container);
    },
  });
  const system = await launch({ project, ports, environment: { TRAINING_TILL_SHIFTS: 'none' } });
  await system.waitUntilReady();
  const old = new StockSystem(system, connectTill(ports, checkout.directory), {});
  const api = new ToDealWithApi(old.api);
  const [chicken, cream] = [await old.item(CHICKEN), await old.item(CREAM)];

  const { priceRises, belowZero, unknownDishes } = await api.toDealWith();
  const place = { warehouseName: PIZZA_WAREHOUSE, venueName: PIZZA_VENUE };
  expect(priceRises.map((one) => ({ ...one, earlierPrice: Number(one.earlierPrice), price: Number(one.price), extraCost: Number(one.extraCost) }))).toEqual([
    { ...place, warehouseId: expect.any(String), stockItemId: chicken.id, name: CHICKEN, unit: 'kg', earlierPrice: 340, price: 386, extraCost: 1748, percent: '13.5', since: expect.any(String), receipts: 1, lastReceiptId: SECOND, supplierName: null },
  ]);
  expect(belowZero).toMatchObject([{ ...place, stockItemId: cream.id, quantity: '-0.5' }]);
  expect(unknownDishes).toEqual([]);

  const body = riseReviewOf(priceRises);
  expect(said(await api.send(body, await old.user(OLGA)))).toEqual({ status: 201, body: { id: body.id } });
  expect((await api.toDealWith()).priceRises).toEqual([]);
  expect((await old.api.wholeAuditLog()).map(({ action, userName }) => [action, userName]), 'the old journal and one entry more').toEqual([['price_rise_reviewed', OLGA], ['shortage_reviewed', ANNA]]);
  expect((await new ShortagesApi(old.api).shortages()).warehouses).toEqual([]);
});
