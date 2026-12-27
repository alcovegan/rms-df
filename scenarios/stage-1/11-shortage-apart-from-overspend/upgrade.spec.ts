import { readRows, type Row } from '../../support/database.js';
import { connectTill } from '../../support/exchange.js';
import { allowStarts } from '../../support/fixtures.js';
import { MorningApi } from '../../support/morning-api.js';
import { addRows, copyRows, prepareOldDatabase } from '../../support/old-database.js';
import { DEFAULT_POINT_OF_SALE, PIZZA_WAREHOUSE } from '../../support/sales-system.js';
import { reviewOf, ShortagesApi } from '../../support/shortages-api.js';
import { expect, test } from '../../support/shortages-system.js';
import { said } from '../../support/stock-counts-system.js';
import { ANNA, CHICKEN, CREAM, OLGA, StockSystem } from '../../support/stock-system.js';
import { createProjectName, findFreePorts } from '../../support/system.js';

/** A database as ticket 10 has left it, with counts from before anybody could review what they had found. */
test.describe.configure({ mode: 'default', timeout: 90_000 });

const MIGRATIONS_OF_TICKET_10 = 11;
const FIXED_ID = /^019b7000-/;
/** A table before those that refer to it. */
const GROUP_TABLES = ['legal_entities', 'brands', 'venues', 'venue_brands', 'warehouses', 'users', 'stock_items', 'dishes', 'dish_prices', 'points_of_sale', 'dish_matches', 'recipes', 'recipe_ingredients', 'suppliers', 'agreed_prices'].map((name) => `rms.${name}`);
const PIZZA_VENUE = 'Пицца на Речной';

const id = (number: number) => `01990000-0000-4000-8000-0000000011${number}`;
const [OPENING, MISTYPED, COUNTED_AGAIN] = [id(11), id(12), id(13)];
const [OPENED_AT, MISTYPED_AT, COUNTED_AT] = ['2026-11-01T07:00:00.000Z', '2026-12-10T18:00:00.000Z', '2026-12-10T18:20:00.000Z'];

function isOfGroup(row: Row): boolean {
  const own = row['id'] ?? row['recipe_id'] ?? row['dish_id'] ?? row['venue_id'];
  return FIXED_ID.test(String(own)) || own === DEFAULT_POINT_OF_SALE;
}

/** By the books 4 kg of chicken and 10 litres of cream. Somebody has typed 32 for 3.2 and has counted the chicken again. */
function writeOldCounts(container: string): void {
  const [warehouse] = readRows(container, 'rms.warehouses').filter(({ name }) => name === PIZZA_WAREHOUSE);
  const [author] = readRows(container, 'rms.users').filter(({ name }) => name === ANNA);
  const items = new Map(readRows(container, 'rms.stock_items').map((row) => [row['name'], row['id']]));
  const [chicken, cream] = [items.get(CHICKEN), items.get(CREAM)];
  const documents = [
    [OPENING, 'stocktake', OPENED_AT, [[chicken, 4, 350], [cream, 10, 200]]],
    [MISTYPED, 'stock_count', MISTYPED_AT, [[chicken, 32, null], [cream, 10, null]]],
    [COUNTED_AGAIN, 'stock_count', COUNTED_AT, [[chicken, 3.2, null]]],
  ] as const;
  for (const [document, kind, happenedAt, lines] of documents) {
    addRows(container, 'rms.documents', [{ id: document, kind }]);
    addRows(container, 'rms.document_versions', [
      { id: document, document_id: document, version: 1, warehouse_id: warehouse?.['id'], author_id: author?.['id'], answered_stock: [], happened_at: happenedAt, recorded_at: happenedAt, is_off_agreement: false },
    ]);
    addRows(container, 'rms.document_lines', lines.map(([item, quantity, price], index) => ({ document_version_id: document, line_number: index + 1, stock_item_id: item, quantity, price })));
  }
  const difference = (document: string, line: number, book: number, quantity: number, cost: number) => ({ document_id: document, line_number: line, book_quantity: book, quantity_difference: quantity, cost_difference: cost });
  addRows(container, 'rms.stock_count_differences', [difference(MISTYPED, 1, 4, 28, 9800), difference(MISTYPED, 2, 10, 0, 0), difference(COUNTED_AGAIN, 1, 32, -28.8, -10080)]);
  addRows(container, 'rms.stock_balances', [
    { warehouse_id: warehouse?.['id'], stock_item_id: chicken, quantity: 3.2, cost: 1120 },
    { warehouse_id: warehouse?.['id'], stock_item_id: cream, quantity: 10, cost: 2000 },
  ]);
  addRows(container, 'rms.audit_log', [
    { user_id: author?.['id'], action: 'stock_count_recorded', document_id: COUNTED_AGAIN, content: { warehouseName: PIZZA_WAREHOUSE, happenedAt: COUNTED_AT, lines: [{ stockItemId: chicken, name: CHICKEN, unit: 'kg', quantity: '3.2', bookQuantity: '32', quantityDifference: '-28.8', costDifference: '-10080' }] } },
  ]);
}

test('a database of ticket 10 tells at once what its old counts have found, and that can be reviewed', async ({ checkout, launch, stock }) => {
  allowStarts(1);
  expect(stock.system.hasExited).toBe(false); // it has installed the packages of the checkout
  const [project, ports] = [createProjectName(), await findFreePorts()];
  await prepareOldDatabase({
    directory: checkout.directory,
    project,
    port: ports.database,
    migrations: MIGRATIONS_OF_TICKET_10,
    fill: (container) => {
      for (const table of GROUP_TABLES) copyRows(stock.container, container, table, isOfGroup);
      writeOldCounts(container);
    },
  });
  const system = await launch({ project, ports, environment: { TRAINING_TILL_SHIFTS: 'none' } });
  await system.waitUntilReady();
  const old = new StockSystem(system, connectTill(ports, checkout.directory), {});
  const api = new ShortagesApi(old.api);
  const chicken = await old.item(CHICKEN);

  const shown = await api.shortages();
  expect(shown).toEqual({
    cost: '280',
    lastCountAt: COUNTED_AT,
    warehouses: [
      {
        warehouseId: expect.any(String),
        warehouseName: PIZZA_WAREHOUSE,
        venueName: PIZZA_VENUE,
        cost: '280',
        items: [
          { countId: COUNTED_AGAIN, stockItemId: chicken.id, name: CHICKEN, unit: 'kg', kind: 'goods', quantity: '0.8', cost: '280', countedAt: COUNTED_AT, userName: ANNA, since: { at: OPENED_AT, isFirst: true }, previousSurplus: null, nextSurplus: null, countsTogether: 2, reviewedBefore: null },
        ],
      },
    ],
  });
  expect((await new MorningApi(old.api).morning()).group).toMatchObject({ shiftCount: 0, overspend: null });

  const body = reviewOf(shown.warehouses[0]?.items ?? []);
  expect(said(await api.send(body, await old.user(OLGA)))).toEqual({ status: 201, body: { id: body.id } });
  expect(await api.shortages()).toEqual({ cost: '0', lastCountAt: COUNTED_AT, warehouses: [] });
  expect((await old.api.wholeAuditLog()).map(({ action, userName }) => [action, userName]), 'the old journal and one entry more').toEqual([['shortage_reviewed', OLGA], ['stock_count_recorded', ANNA]]);

  const { exitCode, output } = await system.runCommand('stock:recalculate');
  expect(exitCode, output).toBe(0);
  expect(await api.shortages(), 'and calculated anew it is still reviewed').toEqual({ cost: '0', lastCountAt: COUNTED_AT, warehouses: [] });
});
