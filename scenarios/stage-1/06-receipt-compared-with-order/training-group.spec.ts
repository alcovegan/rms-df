import { query, readRows, type Row } from '../../support/database.js';
import { connectTill } from '../../support/exchange.js';
import { allowStarts } from '../../support/fixtures.js';
import { mappingOf } from '../../support/json.js';
import { correctionOf, dayAfter } from '../../support/kitchen-api.js';
import { answerText, Kitchen, LEMON_JUICE, MUSTARD, OLIVE_OIL, PARMESAN } from '../../support/kitchen-system.js';
import { addRows, copyRows, prepareOldDatabase } from '../../support/old-database.js';
import { orderLine, orderOf, receiptFor, type Supplier } from '../../support/purchases-api.js';
import { expect, FARM, Purchases, SCENARIO_SUPPLIER, test, WHOLESALE } from '../../support/purchases-system.js';
import { forgetSessions } from '../../support/sessions.js';
import { documentLine, documentOf, minutesAgo } from '../../support/stock-api.js';
import { CHICKEN, EGG, OLGA, StockSystem } from '../../support/stock-system.js';
import { createProjectName, findFreePorts } from '../../support/system.js';

/** What `pnpm group:create M` brings for the purchases, and a database of ticket 08 that goes on with it. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const FIXED_ID = /^019b7000-/;

async function groupSuppliers(purchases: Purchases): Promise<Supplier[]> {
  return (await purchases.api.suppliers()).filter(({ name }) => !name.startsWith(SCENARIO_SUPPLIER));
}

test('without a group every list is empty, and that is not an error', async ({ stock }) => {
  expect(stock.answersWithoutGroup).toMatchObject({
    '/api/suppliers': { status: 200, body: { today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) as unknown, suppliers: [] } },
    '/api/purchase-orders': { status: 200, body: { orders: [] } },
    '/api/off-agreement-receipts': { status: 200, body: { receipts: [] } },
  });
});

test('group M has two suppliers with agreed prices since the first of January, and nothing is ordered', async ({ purchases, stock }) => {
  const suppliers = await groupSuppliers(purchases);
  const price = (name: string, unit: string, amount: string) => ({ name, unit, price: amount, validFrom: '2026-01-01', validTo: null });
  expect(suppliers).toMatchObject([
    // Scenario S2: at these prices the sauce costs exactly 600 roubles.
    { name: WHOLESALE, prices: [price(MUSTARD, 'kg', '300'), price(OLIVE_OIL, 'l', '250'), price(LEMON_JUICE, 'l', '250'), price(PARMESAN, 'kg', '1000')] },
    { name: FARM, prices: [price(CHICKEN, 'kg', '350'), price(EGG, 'piece', '12')] },
  ]);
  for (const { id, prices } of suppliers) for (const one of [id, ...prices.map((agreed) => agreed.id)]) expect(one).toMatch(FIXED_ID);

  const olga = await stock.user(OLGA);
  const ofGroup = readRows(stock.container, 'rms.agreed_prices').filter(({ id }) => FIXED_ID.test(String(id)));
  expect(ofGroup).toHaveLength(6);
  for (const row of ofGroup) expect(Object.values(row), 'Olga has agreed all of them').toContain(olga.id);
  const names = [FARM, WHOLESALE];
  const about = (await stock.api.wholeAuditLog()).filter(({ action, supplier }) => action === 'agreed_price_recorded' && names.includes(String(mappingOf(supplier)['name'])));
  expect(about, 'nobody has done it in RMS').toEqual([]);
  expect(readRows(stock.container, 'rms.purchase_orders').filter(({ id }) => FIXED_ID.test(String(id)))).toEqual([]);
});

/** A table before those that refer to it. */
const GROUP_OF_TICKET_05 = ['legal_entities', 'brands', 'venues', 'venue_brands', 'warehouses', 'users', 'stock_items'].map((name) => `rms.${name}`);
const GROUP_OF_TICKET_08 = [...GROUP_OF_TICKET_05, ...['dishes', 'dish_prices', 'points_of_sale', 'dish_matches', 'recipes', 'recipe_ingredients'].map((name) => `rms.${name}`)];
/** Dishes have recipes since ticket 08. */
const GROUP_OF_TICKET_07 = [...GROUP_OF_TICKET_05, 'rms.recipes', 'rms.recipe_ingredients'];
const MIGRATIONS_OF_TICKET_08 = 8;

/** The rows of the group itself, whatever column says so. */
function isOfGroup(row: Row): boolean {
  const own = row['id'] ?? row['recipe_id'] ?? row['dish_id'] ?? row['venue_id'];
  return FIXED_ID.test(String(own)) || row['name'] === 'Касса на Речной';
}
const isAboutDish = (container: string) => {
  const ids = new Set(readRows(container, 'rms.recipes').filter((row) => row['dish_id'] !== null).map(({ id }) => id));
  return (row: Row) => ids.has(row['id']) || ids.has(row['recipe_id']);
};

const id = (number: number) => `01990000-0000-4000-8000-0000000006${number}`;
const [OPENING, DELIVERY, OLDER_DELIVERY] = [id(11), id(12), id(13)];
const OLD_WAREHOUSE = 'Склад пиццы на Речной';
const DELIVERED_AT = minutesAgo(180);

/** An opening balance and two receipts, the way the server of ticket 08 wrote them down. */
function writeOldDocuments(container: string): void {
  const [warehouse] = readRows(container, 'rms.warehouses').filter(({ name }) => name === OLD_WAREHOUSE);
  const [author] = readRows(container, 'rms.users').filter(({ name }) => name === OLGA);
  const [chicken] = readRows(container, 'rms.stock_items').filter(({ name }) => name === CHICKEN);
  const documents = [
    [OPENING, 'stocktake', 5, 340, minutesAgo(300)],
    [OLDER_DELIVERY, 'goods_receipt', 1, 350, minutesAgo(240)],
    [DELIVERY, 'goods_receipt', 9.5, 360, DELIVERED_AT],
  ] as const;
  for (const [document, kind, quantity, price, happenedAt] of documents) {
    addRows(container, 'rms.documents', [{ id: document, kind }]);
    addRows(container, 'rms.document_versions', [
      { id: document, document_id: document, version: 1, warehouse_id: warehouse?.['id'], happened_at: happenedAt, recorded_at: happenedAt, author_id: author?.['id'], answered_stock: [] },
    ]);
    addRows(container, 'rms.document_lines', [{ document_version_id: document, line_number: 1, stock_item_id: chicken?.['id'], quantity, price }]);
    addRows(container, 'rms.audit_log', [
      {
        user_id: author?.['id'],
        action: `${kind}_recorded`,
        document_id: document,
        content: { warehouseName: OLD_WAREHOUSE, happenedAt, lines: [{ stockItemId: chicken?.['id'], name: CHICKEN, unit: 'kg', quantity: String(quantity), price: String(price) }] },
      },
    ]);
  }
  addRows(container, 'rms.stock_balances', [{ warehouse_id: warehouse?.['id'], stock_item_id: chicken?.['id'], quantity: 15.5, cost: 5470, last_quantity: 15.5, last_cost: 5470 }]);
}

/** Whatever the hour is, there it is another day than in UTC: from 10 o'clock on already tomorrow, before that still yesterday. */
const FAR_TIME_ZONE = new Date().getUTCHours() >= 10 ? 'Pacific/Kiritimati' : 'Pacific/Pago_Pago';
const DAY_MS = 24 * 3_600_000;

test('a database of ticket 08 goes on: old receipts say nothing about agreements, new ones are compared, and the day is the one of the till', async ({
  checkout,
  launch,
  purchases,
  stock,
}) => {
  allowStarts(1);
  expect(stock.system.hasExited).toBe(false); // it has installed the packages of the checkout
  const [project, ports] = [createProjectName(), await findFreePorts()];
  await prepareOldDatabase({
    directory: checkout.directory,
    project,
    port: ports.database,
    migrations: MIGRATIONS_OF_TICKET_08,
    fill: (container) => {
      for (const table of GROUP_OF_TICKET_08) copyRows(stock.container, container, table, isOfGroup);
      writeOldDocuments(container);
    },
  });
  const system = await launch({ project, ports, nodeClockOffsetMs: 3 * DAY_MS, environment: { TRAINING_TILL_SHIFTS: 'none', TILL_TIME_ZONE: FAR_TIME_ZONE } });
  await system.waitUntilReady();
  const old = new Purchases(new Kitchen(new StockSystem(system, connectTill(ports, checkout.directory), {})));
  const { api, container } = old.stock;
  const warehouse = (await api.warehouses()).find(({ name }) => name === OLD_WAREHOUSE);
  if (!warehouse) throw new Error('The old group has its warehouses');
  const [olga, chicken] = [await old.stock.user(OLGA), await old.stock.item(CHICKEN)];

  await test.step('the migration loses nothing and invents nothing', async () => {
    expect(await old.stock.onlyRow(warehouse)).toMatchObject({ quantity: '15.5', cost: '5470' });
    const entries = await api.wholeAuditLog();
    expect(entries.map(({ documentId }) => documentId)).toEqual([DELIVERY, OLDER_DELIVERY, OPENING]);
    for (const entry of entries) expect(entry, 'nobody was asked about an order then').not.toHaveProperty('purchase');
    expect(await old.api.offAgreement()).toEqual([]);
    expect(await old.api.orders()).toEqual([]);
    expect(await old.api.suppliers()).toEqual([]);
  });

  await test.step('an old receipt sent again is the same one, and its corrected price does not make it a purchase without an agreement', async () => {
    const again = documentOf(warehouse, [documentLine(chicken, '9.5', '360')], { id: DELIVERY, happenedAt: DELIVERED_AT });
    expect((await old.api.sendReceipt(again, olga)).status).toBe(200);
    const corrected = await old.kitchen.api.sendCorrection('goods_receipt', OLDER_DELIVERY, correctionOf(1, { 1: '360' }), olga);
    expect(corrected.status, answerText(corrected)).toBe(201);
    expect(await old.api.offAgreement()).toEqual([]);
  });

  await test.step('the command brings the suppliers and their prices, the same as in a new group, once', async () => {
    const structure = GROUP_OF_TICKET_08.map((table) => readRows(container, table));
    const [entries, rows] = [await api.wholeAuditLog(), await api.stock(warehouse)];
    const { exitCode, output } = await system.runCommand('group:create', 'M');
    expect(exitCode, output).toBe(0);
    expect(await old.api.suppliers()).toEqual(await groupSuppliers(purchases));
    expect(GROUP_OF_TICKET_08.map((table) => readRows(container, table))).toEqual(structure);
    expect(await api.wholeAuditLog(), 'nothing in the journal').toEqual(entries);
    expect(await api.stock(warehouse)).toEqual(rows);

    const again = await system.runCommand('group:create', 'M');
    expect(again.exitCode, again.output).not.toBe(0);
    expect(await old.api.suppliers()).toEqual(await groupSuppliers(purchases));
  });

  await test.step('an order and its receipt are compared, and a new receipt without an order is marked', async () => {
    const price = (await old.api.supplier(await old.supplierNamed(FARM))).prices.find(({ stockItemId }) => stockItemId === chicken.id);
    if (!price) throw new Error('The chicken has an agreed price');
    const order = await old.order(orderOf(await old.supplierNamed(FARM), warehouse, [orderLine('10', price)]), olga);
    await old.receive(receiptFor(order, [documentLine(chicken, '9.5', '360')]), olga);
    expect(await old.api.order(order)).toMatchObject({ state: 'received', overpaid: '95', lines: [{ quantityDifference: '-0.5' }] });
    const off = await old.receive(documentOf(warehouse, [documentLine(chicken, '1', '400')]), olga);
    expect((await old.api.offAgreement()).map(({ documentId }) => documentId)).toEqual([off.id]);
  });

  await test.step('today is the day where the till stands: neither the one of UTC nor the one of the server', async () => {
    const today = await old.api.today();
    expect(today, 'the same day as for the recipes').toBe(await old.kitchen.api.today());
    expect(today).toBe(query(container, `select (now() at time zone '${FAR_TIME_ZONE}')::date`));
    const supplier = old.supplier();
    const orderAt = async (validFrom: string, validTo: string | null) => {
      const price = await old.agree(supplier, chicken, '350', { validFrom, validTo }, olga);
      return (await old.api.sendOrder(orderOf(supplier, warehouse, [orderLine('1', price)]), olga)).status;
    };
    // Every next one is recorded later, and it begins later or on the same day.
    expect(await orderAt(dayAfter(today, -1), dayAfter(today, -1)), 'yesterday is over').toBe(409);
    expect(await orderAt(dayAfter(today, -1), today), 'today is the last day').toBe(201);
    expect(await orderAt(dayAfter(today, 1), null), 'tomorrow has not begun').toBe(409);
    expect(await orderAt(today, null), 'today has').toBe(201);
  });
});

test('the command completes a group M of ticket 05 and one of ticket 07 with the same suppliers', async ({ checkout, launch, purchases, stock }) => {
  allowStarts(1);
  const system = await launch({ environment: { TRAINING_TILL_SHIFTS: 'none' } });
  await system.waitUntilReady();
  const container = system.databaseContainer;
  const own = new Purchases(new Kitchen(new StockSystem(system, connectTill(system.ports, checkout.directory), {})));
  const ofDish = isAboutDish(stock.container);
  const groups = {
    'ticket 05': { tables: GROUP_OF_TICKET_05, isWanted: (row: Row) => isOfGroup(row) && row['kind'] !== 'preparation' },
    'ticket 07': { tables: GROUP_OF_TICKET_07, isWanted: (row: Row) => isOfGroup(row) && !ofDish(row) },
  };
  for (const [what, { tables, isWanted }] of Object.entries(groups)) {
    query(container, `truncate ${GROUP_OF_TICKET_08.join(', ')}, rms.suppliers cascade`);
    // The people are gone and their sessions with them.
    forgetSessions(system.project);
    for (const table of tables) copyRows(stock.container, container, table, isWanted);
    expect(await own.api.suppliers(), what).toEqual([]);

    const { exitCode, output } = await system.runCommand('group:create', 'M');

    expect(exitCode, `${what}: ${output}`).toBe(0);
    expect(await own.api.suppliers(), what).toEqual(await groupSuppliers(purchases));
    for (const name of ['dishes', 'recipes']) {
      const ids = (from: string) => readRows(from, `rms.${name}`).map((row) => String(row['id'])).filter((one) => FIXED_ID.test(one)).toSorted();
      expect(ids(container), `${what}: the ${name} as well`).toEqual(ids(stock.container));
    }
  }
});
