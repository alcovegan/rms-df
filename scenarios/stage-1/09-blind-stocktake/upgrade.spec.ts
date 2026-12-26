import { readRows, type Row } from '../../support/database.js';
import { connectTill } from '../../support/exchange.js';
import { allowStarts } from '../../support/fixtures.js';
import { correctionOf } from '../../support/kitchen-api.js';
import { answerText, Kitchen } from '../../support/kitchen-system.js';
import { addRows, copyRows, prepareOldDatabase } from '../../support/old-database.js';
import { CAESAR, DEFAULT_POINT_OF_SALE, PIZZA_WAREHOUSE, Trade } from '../../support/sales-system.js';
import { documentLine, documentOf, minutesAgo } from '../../support/stock-api.js';
import { counted, countOf, CountsApi } from '../../support/stock-counts-api.js';
import { expect, said, test } from '../../support/stock-counts-system.js';
import { CHICKEN, OLGA, StockSystem } from '../../support/stock-system.js';
import { createProjectName, findFreePorts } from '../../support/system.js';
import { line, newShiftNumber, receipt, tillTime } from '../../support/training-shifts.js';

/** A database as ticket 06 has left it: group M with suppliers, an opening balance and deliveries. */
test.describe.configure({ mode: 'default', timeout: 90_000 });

const MIGRATIONS_OF_TICKET_06 = 9;
const FIXED_ID = /^019b7000-/;
/** A table before those that refer to it. */
const PEOPLE_AND_GOODS = ['legal_entities', 'brands', 'venues', 'venue_brands', 'warehouses', 'users', 'stock_items'];
const MENU_AND_PURCHASES = ['dishes', 'dish_prices', 'points_of_sale', 'dish_matches', 'recipes', 'recipe_ingredients', 'suppliers', 'agreed_prices'];
const GROUP_TABLES = [...PEOPLE_AND_GOODS, ...MENU_AND_PURCHASES].map((name) => `rms.${name}`);

const HOUR_MS = 3_600_000;
const id = (number: number) => `01990000-0000-4000-8000-0000000009${number}`;
const [OPENING, DELIVERY] = [id(11), id(12)];
const [OPENED_AT, DELIVERED_AT] = [minutesAgo(300), minutesAgo(240)];

function isOfGroup(row: Row): boolean {
  const own = row['id'] ?? row['recipe_id'] ?? row['dish_id'] ?? row['venue_id'];
  return FIXED_ID.test(String(own)) || own === DEFAULT_POINT_OF_SALE;
}

/** S1 the way the server of ticket 06 wrote it down. */
function writeOldDocuments(container: string): void {
  const [warehouse] = readRows(container, 'rms.warehouses').filter(({ name }) => name === PIZZA_WAREHOUSE);
  const [author] = readRows(container, 'rms.users').filter(({ name }) => name === OLGA);
  const [chicken] = readRows(container, 'rms.stock_items').filter(({ name }) => name === CHICKEN);
  const documents = [[OPENING, 'stocktake', 5, 340, OPENED_AT], [DELIVERY, 'goods_receipt', 9.5, 360, DELIVERED_AT]] as const;
  for (const [document, kind, quantity, price, happenedAt] of documents) {
    addRows(container, 'rms.documents', [{ id: document, kind }]);
    addRows(container, 'rms.document_versions', [
      {
        id: document,
        document_id: document,
        version: 1,
        warehouse_id: warehouse?.['id'],
        author_id: author?.['id'],
        answered_stock: [],
        happened_at: happenedAt,
        recorded_at: happenedAt,
        is_off_agreement: kind === 'goods_receipt',
      },
    ]);
    addRows(container, 'rms.document_lines', [{ document_version_id: document, line_number: 1, stock_item_id: chicken?.['id'], quantity, price }]);
    const lines = [{ stockItemId: chicken?.['id'], name: CHICKEN, unit: 'kg', quantity: String(quantity), price: String(price) }];
    addRows(container, 'rms.audit_log', [
      {
        user_id: author?.['id'],
        action: `${kind}_recorded`,
        document_id: document,
        content: { warehouseName: PIZZA_WAREHOUSE, happenedAt, lines, ...(kind === 'goods_receipt' ? { purchase: null } : {}) },
      },
    ]);
  }
  addRows(container, 'rms.stock_balances', [{ warehouse_id: warehouse?.['id'], stock_item_id: chicken?.['id'], quantity: 14.5, cost: 5120 }]);
}

test('a database of ticket 06 goes on by itself: nothing is lost, and what it knows can be counted', async ({ checkout, launch, stock }) => {
  allowStarts(1);
  expect(stock.system.hasExited).toBe(false); // it has installed the packages of the checkout
  const [project, ports] = [createProjectName(), await findFreePorts()];
  await prepareOldDatabase({
    directory: checkout.directory,
    project,
    port: ports.database,
    migrations: MIGRATIONS_OF_TICKET_06,
    fill: (container) => {
      for (const table of GROUP_TABLES) copyRows(stock.container, container, table, isOfGroup);
      writeOldDocuments(container);
    },
  });
  const system = await launch({ project, ports, environment: { TRAINING_TILL_SHIFTS: 'none', TILL_POLL_SECONDS: '1' } });
  await system.waitUntilReady();
  const old = new StockSystem(system, connectTill(ports, checkout.directory), {});
  const [trade, counts] = [new Trade(new Kitchen(old)), new CountsApi(old.api)];
  const warehouse = (await old.api.warehouses()).find(({ name }) => name === PIZZA_WAREHOUSE);
  if (!warehouse) throw new Error('The old group has its warehouses');
  const [olga, chicken] = [await old.user(OLGA), await old.item(CHICKEN)];

  await test.step('the migration loses nothing and invents nothing', async () => {
    expect(await old.onlyRow(warehouse)).toMatchObject({ quantity: '14.5', cost: '5120', averagePrice: '353.1' });
    expect((await old.api.auditLog()).map(({ documentId, action }) => [documentId, action])).toEqual([
      [DELIVERY, 'goods_receipt_recorded'],
      [OPENING, 'stocktake_recorded'],
    ]);
    const again = documentOf(warehouse, [documentLine(chicken, '9.5', '360')], { id: DELIVERY, happenedAt: DELIVERED_AT });
    expect((await old.api.send('goods_receipt', again, olga)).status, 'an old delivery sent again is the same one').toBe(200);
  });

  await test.step('70 portions are sold, and the old warehouse is counted: S4', async () => {
    const sold = { ...receipt(1, { ...line(CAESAR.name, '31500', '70'), dishCode: CAESAR.code }), closedAt: tillTime(-HOUR_MS) };
    const openedAt = tillTime(-36 * HOUR_MS);
    const shift = { number: newShiftNumber(), accountingDay: openedAt.slice(0, 10), openedAt, closedAt: tillTime(), receipts: [sold] };
    await old.till.putShifts(shift);
    await trade.api.waitForCosts(shift.number);
    expect(said(await counts.sheet(warehouse))).toEqual({ status: 200, body: { items: [{ stockItemId: chicken.id, name: CHICKEN, unit: 'kg', kind: 'goods' }] } });

    const body = countOf(warehouse, [counted(chicken, '3.2')]);
    const answer = await counts.send(body, olga);
    expect(answer.status, answerText(answer)).toBe(201);
    expect(await counts.show(body.id)).toMatchObject({ shortageCost: '282.4827586207', surplusCost: '0', lines: [{ bookQuantity: '4', quantityDifference: '-0.8' }] });
    expect(await old.onlyRow(warehouse)).toMatchObject({ quantity: '3.2', cost: '1129.9310344827' });

    await test.step('an old delivery is corrected, and everything can be calculated again', async () => {
      const corrected = await trade.kitchen.api.sendCorrection('goods_receipt', DELIVERY, correctionOf(1, { 1: '370' }), olga);
      expect(corrected.status, answerText(corrected)).toBe(201);
      const shown = await counts.show(body.id);
      expect(shown).toMatchObject({ shortageCost: '287.724137931' });
      const row = await old.onlyRow(warehouse);
      await trade.kitchen.recalculate();
      expect(await counts.show(body.id)).toEqual(shown);
      expect(await old.onlyRow(warehouse)).toEqual(row);
    });
  });
});
