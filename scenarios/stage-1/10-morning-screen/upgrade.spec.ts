import { query, readRows, type Row } from '../../support/database.js';
import { connectTill } from '../../support/exchange.js';
import { allowStarts } from '../../support/fixtures.js';
import { dayAfter } from '../../support/kitchen-api.js';
import { SAUCE } from '../../support/kitchen-system.js';
import { MorningApi, targetOf } from '../../support/morning-api.js';
import { expect, inShownKopecks, test, tradeOf, venueOf } from '../../support/morning-system.js';
import { addRows, copyRows, prepareOldDatabase } from '../../support/old-database.js';
import { CAESAR, DEFAULT_POINT_OF_SALE, PIZZA_WAREHOUSE } from '../../support/sales-system.js';
import { CHICKEN, OLGA, StockSystem } from '../../support/stock-system.js';
import { createProjectName, findFreePorts } from '../../support/system.js';
import { momentOf } from '../../support/training-shifts.js';

/** A database as ticket 09 has left it: group M, S1 to S3 of yesterday, and a count of what was left. The server is three days ahead. */
test.describe.configure({ mode: 'default', timeout: 90_000 });

const MIGRATIONS_OF_TICKET_09 = 10;
const FIXED_ID = /^019b7000-/;
/** A table before those that refer to it. */
const GROUP_TABLES = ['legal_entities', 'brands', 'venues', 'venue_brands', 'warehouses', 'users', 'stock_items', 'dishes', 'dish_prices', 'points_of_sale', 'dish_matches', 'recipes', 'recipe_ingredients', 'suppliers', 'agreed_prices'].map((name) => `rms.${name}`);
/** Whatever the hour is, there it is another day than in UTC: from 10 o'clock on already tomorrow, before that still yesterday. */
const FAR_TIME_ZONE = new Date().getUTCHours() >= 10 ? 'Pacific/Kiritimati' : 'Pacific/Pago_Pago';
const DAY_MS = 24 * 3_600_000;
const PIZZA_VENUE = { id: '019b7000-0000-7000-8000-000000000301', name: 'Пицца на Речной' };

const id = (number: number) => `01990000-0000-4000-8000-0000000010${number}`;
const [OPENING, DELIVERY, COUNT, SHIFT, VERSION] = [id(11), id(12), id(13), id(21), id(22)];

function isOfGroup(row: Row): boolean {
  const own = row['id'] ?? row['recipe_id'] ?? row['dish_id'] ?? row['venue_id'];
  return FIXED_ID.test(String(own)) || own === DEFAULT_POINT_OF_SALE;
}

const utc = (day: string, time: string) => new Date(momentOf(`${day}T${time}`)).toISOString();

/** The way the server of ticket 09 wrote them down. Everything calculated is left out: it makes that itself. */
function writeOldDays(container: string, day: string): void {
  const [warehouse] = readRows(container, 'rms.warehouses').filter(({ name }) => name === PIZZA_WAREHOUSE);
  const [author] = readRows(container, 'rms.users').filter(({ name }) => name === OLGA);
  const items = new Map(readRows(container, 'rms.stock_items').map((row) => [row['name'], row['id']]));
  const documents = [
    [OPENING, 'stocktake', utc(dayAfter(day, -40), '10:00:00'), [[CHICKEN, 5, 340], [SAUCE, 2, 300]]],
    [DELIVERY, 'goods_receipt', utc(dayAfter(day, -1), '14:05:00'), [[CHICKEN, 9.5, 360]]],
    [COUNT, 'stock_count', utc(day, '23:50:00'), [[CHICKEN, 12.2, null]]],
  ] as const;
  for (const [document, kind, happenedAt, lines] of documents) {
    addRows(container, 'rms.documents', [{ id: document, kind }]);
    addRows(container, 'rms.document_versions', [
      { id: document, document_id: document, version: 1, warehouse_id: warehouse?.['id'], author_id: author?.['id'], answered_stock: [], happened_at: happenedAt, recorded_at: happenedAt, is_off_agreement: kind === 'goods_receipt' },
    ]);
    addRows(container, 'rms.document_lines', lines.map(([name, quantity, price], index) => ({ document_version_id: document, line_number: index + 1, stock_item_id: items.get(name), quantity, price })));
  }
  addRows(container, 'rms.audit_log', [
    { user_id: author?.['id'], action: 'goods_receipt_recorded', document_id: DELIVERY, content: { warehouseName: PIZZA_WAREHOUSE, happenedAt: documents[1][2], purchase: null, lines: [{ stockItemId: items.get(CHICKEN), name: CHICKEN, unit: 'kg', quantity: '9.5', price: '360' }] } },
  ]);
  addRows(container, 'rms.shifts', [{ id: SHIFT, till_shift_id: 'смена-до-обновления' }]);
  addRows(container, 'rms.shift_versions', [
    { id: VERSION, shift_id: SHIFT, version: 1, loaded_at: utc(day, '23:31:00'), number: 241, accounting_day: day, opened_at: utc(day, '09:00:00'), closed_at: utc(day, '23:30:00'), point_of_sale_id: DEFAULT_POINT_OF_SALE, receipt_count: 10, total: 4500 },
  ]);
  const hours = Array.from({ length: 10 }, (_receipt, index) => 10 + index);
  addRows(container, 'rms.sale_lines', hours.map((hour, index) => ({ shift_version_id: VERSION, receipt_number: index + 1, dish_code: CAESAR.code, dish_name: CAESAR.name, quantity: 1, sum: 450, sold_at: utc(day, `${hour}:15:00`) })));
  addRows(container, 'rms.till_exchange', [{ is_only_row: true, last_success_at: utc(day, '23:31:00') }]);
}

test('a database of ticket 09 opens its morning by itself: yesterday is there, and only the target is missing', async ({ checkout, launch, stock }) => {
  allowStarts(1);
  expect(stock.system.hasExited).toBe(false); // it has installed the packages of the checkout
  const day = query(stock.container, `select ((now() at time zone '${FAR_TIME_ZONE}')::date - 1)::text`);
  const [project, ports] = [createProjectName(), await findFreePorts()];
  await prepareOldDatabase({
    directory: checkout.directory,
    project,
    port: ports.database,
    migrations: MIGRATIONS_OF_TICKET_09,
    fill: (container) => {
      for (const table of GROUP_TABLES) copyRows(stock.container, container, table, isOfGroup);
      writeOldDays(container, day);
    },
  });
  const system = await launch({ project, ports, nodeClockOffsetMs: 3 * DAY_MS, environment: { TRAINING_TILL_SHIFTS: 'none', TILL_POLL_SECONDS: '1', TILL_TIME_ZONE: FAR_TIME_ZONE } });
  await system.waitUntilReady();
  const old = new StockSystem(system, connectTill(ports, checkout.directory), {});
  const [morning, trade] = [new MorningApi(old.api), tradeOf(old)];
  const shown = async () => venueOf(await morning.morning(), PIZZA_VENUE);

  await test.step('the figures are there without a target', async () => {
    await old.shifts.waitUntilCalculated();
    expect((await morning.morning()).day, 'by the zone of the venue and the clock of the database, not by those of the server').toBe(day);
    expect(await shown()).toMatchObject({ target: null, state: 'calculated', receiptCount: 10, revenue: '4500', cost: '619.655172414', foodCost: '13.8', overspend: null, deviation: null, causes: [] });
    expect((await old.api.wholeAuditLog()).map(({ documentId }) => documentId), 'and the journal is what it was').toEqual([DELIVERY]);
  });

  await test.step('the owner sets it: S5', async () => {
    const answer = await morning.sendTarget(targetOf(PIZZA_VENUE, '13'), await old.user(OLGA));
    expect(answer).toMatchObject({ status: 201, body: { validFrom: day } });
    const venue = await shown();
    expect(venue).toMatchObject({ target: '13', overspend: '34.655172414', deviation: '0.8' });
    expect(venue.causes.map(({ name, contribution }) => [name, inShownKopecks(contribution)])).toEqual([[CHICKEN, '19.66']]);
    expect((await morning.venueDay(PIZZA_VENUE.id, day)).items[0]?.documents.map(({ kind, quantity, price }) => [kind, quantity, price])).toEqual([['goods_receipt', '9.5', '360'], ['stocktake', '5', '340']]);
    expect(await morning.targetEntries(PIZZA_VENUE)).toMatchObject([{ percent: '13', previousPercent: null }]);
  });

  await test.step('and everything can be calculated anew', async () => {
    const before = await shown();
    await trade.kitchen.recalculate();
    expect(await shown()).toEqual(before);
  });
});
