import { databaseContainer } from '../../support/docker.js';
import { query, readRows, readTables } from '../../support/database.js';
import { connectTill, fastExchange } from '../../support/exchange.js';
import { allowStarts } from '../../support/fixtures.js';
import { mappingOf } from '../../support/json.js';
import { correctionOf } from '../../support/kitchen-api.js';
import { answerText, Kitchen, OLIVE_OIL, SAUCE } from '../../support/kitchen-system.js';
import { addRows, copyRows, prepareOldDatabase } from '../../support/old-database.js';
import { findFreePort } from '../../support/ports.js';
import { CAESAR, expect, PASTA, PIZZA_WAREHOUSE, test, Trade } from '../../support/sales-system.js';
import { type IikoShift, SmallIiko } from '../../support/small-iiko.js';
import { CHICKEN, StockSystem } from '../../support/stock-system.js';
import { createProjectName, findFreePorts } from '../../support/system.js';
import { line, momentOf, receipt, rowsOfList, tillDay } from '../../support/training-shifts.js';
import { TrainingTill } from '../../support/training-till.js';

/**
 * A database as ticket 07 has left it: group M without dishes, goods and sauce on the stock, a price that was corrected,
 * and shifts that know neither their point of sale nor when anything was sold.
 */
test.describe.configure({ mode: 'default', timeout: 90_000 });

const MIGRATIONS_OF_TICKET_07 = 6;
const FIXED_ID = /^019b7000-/;
/** A table before those that refer to it. */
const GROUP_TABLES = ['legal_entities', 'brands', 'venues', 'venue_brands', 'warehouses', 'users', 'stock_items'].map((name) => `rms.${name}`);
const ACCESS = { login: 'scenario', password: 'scenario-secret-8103' };
const POINT_OF_SALE = '1b17ee6b-c499-4916-9347-fe854d3067b4';

const id = (number: number) => `01990000-0000-4000-8000-0000000008${number}`;
const [OPENING, DELIVERY, CORRECTION, COOKING] = [id(11), id(12), id(13), id(14)];

const [DAY, EARLIER_DAY] = [tillDay(-1), tillDay(-3)];
const caesar = (quantity: string, sum: string) => ({ ...line(CAESAR.name, sum, quantity), dishCode: CAESAR.code });
const paid = (day: string, hour: string, number: number | null, ...lines: Parameters<typeof receipt>[1][]) => ({ ...receipt(number, ...lines), closedAt: `${day}T${hour}` });

/** Before anything was counted, between the delivery and the sauce, and after everything. */
const SHIFT: IikoShift & { readonly number: number } = {
  number: 731,
  accountingDay: DAY,
  openedAt: `${DAY}T09:00:00`,
  closedAt: `${DAY}T23:00:00`,
  pointOfSale: POINT_OF_SALE,
  receipts: [paid(DAY, '12:00:00', 1, caesar('10', '4500')), paid(DAY, '13:00:00', 2, line('Чай', '180')), paid(DAY, '14:00:00', null, { ...line(PASTA.name, '520'), dishCode: PASTA.code })],
};
/** The till corrects it while RMS is being brought up to date. */
const CORRECTED: IikoShift & { readonly number: number } = {
  number: 730,
  accountingDay: EARLIER_DAY,
  openedAt: `${EARLIER_DAY}T09:00:00`,
  closedAt: `${EARLIER_DAY}T23:00:00`,
  pointOfSale: POINT_OF_SALE,
  receipts: [paid(EARLIER_DAY, '12:00:00', 1, caesar('2', '900')), paid(EARLIER_DAY, '13:00:00', 2, caesar('1', '450'))],
};

function utc(localTime: string): string {
  return new Date(momentOf(localTime)).toISOString();
}

/** Shifts as the exchange of ticket 03 has written them down. */
function writeOldShift(container: string, shift: typeof SHIFT, tillShiftId: string, index: number): void {
  const [shiftId, versionId] = [id(20 + index), id(30 + index)];
  const lines = shift.receipts.flatMap(({ number, lines: sold }) => sold.map((one) => ({ number, ...one })));
  addRows(container, 'rms.shifts', [{ id: shiftId, till_shift_id: tillShiftId }]);
  addRows(container, 'rms.shift_versions', [
    {
      id: versionId,
      shift_id: shiftId,
      version: 1,
      loaded_at: utc(`${shift.accountingDay}T23:01:00`),
      number: shift.number,
      accounting_day: shift.accountingDay,
      opened_at: utc(shift.openedAt),
      closed_at: utc(shift.closedAt ?? ''),
      receipt_count: shift.receipts.length,
      total: lines.reduce((sum, { sum: one }) => sum + Number(one), 0),
    },
  ]);
  addRows(
    container,
    'rms.sale_lines',
    lines.map(({ number, dishCode, dishName, quantity, sum }) => ({ shift_version_id: versionId, receipt_number: number, dish_code: dishCode, dish_name: dishName, quantity, sum })),
  );
}

/** The documents of S1 and S2 on the morning of the later shift, the way the server of ticket 07 wrote them down. */
function writeOldDocuments(container: string): void {
  const [author] = readRows(container, 'rms.users');
  const [warehouse] = readRows(container, 'rms.warehouses').filter(({ name }) => name === PIZZA_WAREHOUSE);
  const items = new Map(readRows(container, 'rms.stock_items').map((row) => [row['name'], row['id']]));
  const [recipe] = readRows(container, 'rms.recipes').filter((row) => row['preparation_id'] === items.get(SAUCE));
  const about = { warehouse_id: warehouse?.['id'], author_id: author?.['id'], answered_stock: [] };
  const goods = [[CHICKEN, 5, 340], [OLIVE_OIL, 1.2, 250], ['Яйцо', 10, 12], ['Сыр пармезан', 0.1, 1000], ['Горчица дижонская', 0.1, 300], ['Сок лимонный', 0.2, 250]] as const;
  for (const [document, kind] of [[OPENING, 'stocktake'], [DELIVERY, 'goods_receipt'], [COOKING, 'cooking']]) addRows(container, 'rms.documents', [{ id: document, kind }]);
  const version = (versionId: string, document: string, number: number, time: string) =>
    addRows(container, 'rms.document_versions', [{ id: versionId, document_id: document, version: number, happened_at: utc(`${DAY}T${time}`), recorded_at: utc(`${DAY}T${time}`), ...about }]);
  const lines = (versionId: string, all: readonly (readonly [string, number, number | null])[]) =>
    addRows(container, 'rms.document_lines', all.map(([name, quantity, price], index) => ({ document_version_id: versionId, line_number: index + 1, stock_item_id: items.get(name), quantity, price })));
  version(OPENING, OPENING, 1, '08:00:00');
  lines(OPENING, goods);
  version(DELIVERY, DELIVERY, 1, '09:00:00');
  lines(DELIVERY, [[CHICKEN, 9.5, 350]]);
  // Somebody has corrected 350 to 360.
  version(CORRECTION, DELIVERY, 2, '09:00:00');
  lines(CORRECTION, [[CHICKEN, 9.5, 360]]);
  version(COOKING, COOKING, 1, '10:00:00');
  lines(COOKING, goods.slice(1).map(([name, quantity]) => [name, quantity, null] as const));
  addRows(container, 'rms.cookings', [{ document_version_id: COOKING, preparation_id: items.get(SAUCE), quantity: 2, recipe_id: recipe?.['id'], answered_cost: 600 }]);
  const balances = [[CHICKEN, 14.5, 5120], [SAUCE, 2, 600], ...goods.slice(1).map(([name]) => [name, 0, 0] as const)] as const;
  addRows(container, 'rms.stock_balances', balances.map(([name, quantity, cost]) => ({ warehouse_id: warehouse?.['id'], stock_item_id: items.get(name), quantity, cost })));
  addRows(container, 'rms.audit_log', [
    { user_id: author?.['id'], action: 'goods_receipt_recorded', document_id: DELIVERY, content: { warehouseName: PIZZA_WAREHOUSE, happenedAt: utc(`${DAY}T09:00:00`), lines: [{ stockItemId: items.get(CHICKEN), name: CHICKEN, unit: 'kg', quantity: '9.5', price: '350' }] } },
  ]);
}

test('a database of ticket 07 with shifts and documents goes on: moments and points of sale come without a new version, costs follow', async ({ checkout, launch, stock }) => {
  allowStarts(1);
  expect(stock.system.hasExited).toBe(false); // it has installed the packages of the checkout
  const iiko = new SmallIiko(await findFreePort(), ACCESS);
  await iiko.open();
  try {
    iiko.put(SHIFT, CORRECTED);
    const client = new TrainingTill(iiko.url, ACCESS);
    const listed = await client.withPlace(async (token) => rowsOfList((await client.listShifts(token, EARLIER_DAY, DAY)).text));
    const tillIds = new Map(listed.map((shift) => [shift['sessionNumber'], String(shift['id'])]));
    const [project, ports] = [createProjectName(), await findFreePorts()];
    await prepareOldDatabase({
      directory: checkout.directory,
      project,
      port: ports.database,
      migrations: MIGRATIONS_OF_TICKET_07,
      fill: (container) => {
        for (const table of GROUP_TABLES) copyRows(stock.container, container, table, (row) => FIXED_ID.test(String(row['id'] ?? row['venue_id'])));
        const isOfTicket07 = (key: string) => (row: Readonly<Record<string, unknown>>) => /^019b7000-0000-7000-8000-00000000080[12]$/.test(String(row[key]));
        const recipes = readRows(stock.container, 'rms.recipes').filter(isOfTicket07('id'));
        addRows(container, 'rms.recipes', recipes.map((row) => ({ id: row['id'], preparation_id: row['preparation_id'], valid_from: row['valid_from'], output: row['output'], author_id: row['author_id'], recorded_at: row['recorded_at'] })));
        copyRows(stock.container, container, 'rms.recipe_ingredients', isOfTicket07('recipe_id'));
        writeOldDocuments(container);
        writeOldShift(container, SHIFT, tillIds.get(SHIFT.number) ?? '', 1);
        // One portion was corrected in the till since the last visit.
        writeOldShift(container, { ...CORRECTED, receipts: [CORRECTED.receipts[0] ?? receipt(1), paid(EARLIER_DAY, '13:00:00', 2, caesar('4', '1800'))] }, tillIds.get(CORRECTED.number) ?? '', 2);
        addRows(container, 'rms.till_exchange', [{ is_only_row: true, last_success_at: utc(`${DAY}T23:01:00`) }]);
      },
    });

    const system = await launch({ project, ports, environment: fastExchange({ url: iiko.url }, ACCESS) });
    await system.waitUntilReady();
    const trade = new Trade(new Kitchen(new StockSystem(system, connectTill(ports, checkout.directory), {})));
    const warehouse = (await trade.stock.api.warehouses()).find(({ name }) => name === PIZZA_WAREHOUSE);
    if (!warehouse) throw new Error('The old group has its warehouses');
    const read = async () => (await trade.stock.api.stock(warehouse)).map(({ name, quantity, cost }) => `${name}: ${quantity} for ${cost}`);
    expect(databaseContainer(project)).toBe(system.databaseContainer);

    await test.step('the migration loses nothing, and the shifts are there without a cost', async () => {
      await trade.stock.shifts.waitForSuccesses();
      const shift = await trade.api.waitForCosts(SHIFT.number);
      expect(shift).toMatchObject({ total: '5200', receiptCount: 3, pointOfSale: null });
      expect(shift.costing).toEqual({ state: 'calculated', cost: null, foodCost: null, revenueWithoutCost: '5200' });
      expect(await read()).toEqual(expect.arrayContaining([`${CHICKEN}: 14.5 for 5120`, `${SAUCE}: 2 for 600`]));
    });

    await test.step('the old version of the untouched shift stays the only one, and nobody writes that it was corrected', async () => {
      const shift = await trade.api.waitForCosts(SHIFT.number);
      expect(shift.versions).toEqual([{ version: 1, loadedAt: utc(`${DAY}T23:01:00`), receiptCount: 3, total: '5200' }]);
      expect(await trade.api.correctionsOf(shift.id)).toEqual([]);
      expect(readRows(system.databaseContainer, 'rms.shift_versions')).toHaveLength(3);
    });

    await test.step('the shift that has changed meanwhile gets a new version and an entry', async () => {
      const shift = await trade.api.waitForCosts(CORRECTED.number, ({ total }) => total === '1350');
      expect(shift.versions.map(({ version, total }) => [version, total])).toEqual([[2, '1350'], [1, '2700']]);
      expect(await trade.api.correctionsOf(shift.id)).toMatchObject([{ total: '1350', previousTotal: '2700', shift: { number: CORRECTED.number } }]);
    });

    await test.step('the command brings the dishes, the matches and the point of sale, once', async () => {
      const structure = GROUP_TABLES.map((table) => readRows(system.databaseContainer, table));
      const entries = await trade.stock.api.wholeAuditLog();
      const { exitCode, output } = await system.runCommand('group:create', 'M');
      expect(exitCode, output).toBe(0);
      expect(GROUP_TABLES.map((table) => readRows(system.databaseContainer, table))).toEqual(structure);
      expect(await trade.stock.api.wholeAuditLog(), 'nothing in the journal').toEqual(entries);
      const ofGroup = async (one: Trade) => (await one.api.dishes()).dishes.filter((dish) => FIXED_ID.test(dish.id));
      expect(await ofGroup(trade), 'the same as in a new group').toEqual(await ofGroup(new Trade(new Kitchen(stock))));

      const facts = () => Object.entries(readTables(system.databaseContainer)).filter(([name]) => /\.(dishes|dish_prices|dish_matches|points_of_sale|recipes|recipe_ingredients|stock_items)$/.test(name));
      const before = facts();
      const again = await system.runCommand('group:create', 'M');
      expect(again.exitCode, again.output).not.toBe(0);
      expect(facts()).toEqual(before);
    });

    await test.step('S3 for a shift that was loaded before RMS could count', async () => {
      const shift = await trade.api.waitForCosts(SHIFT.number, ({ costing }) => costing.cost !== null);
      expect(shift.pointOfSale).toEqual({ name: 'Касса на Речной', warehouseName: PIZZA_WAREHOUSE });
      expect(shift.costing).toMatchObject({ cost: '619.6551724138', revenueWithoutCost: '700' });
      expect(shift.dishes.map(({ dishCode, problem }) => [dishCode, problem])).toEqual([
        [CAESAR.code, null],
        [PASTA.code, 'no_recipe'],
        ['code Чай', 'unmatched'],
      ]);
      const earlier = await trade.api.waitForCosts(CORRECTED.number);
      expect(earlier.dishes.map(({ problem }) => problem), 'sold two days before anything was counted').toEqual(['no_price_yet']);
      expect(await read()).toEqual(expect.arrayContaining([`${CHICKEN}: 13 for 4590.3448275862`, `${SAUCE}: 1.7 for 510`]));
    });

    await test.step('and it follows the old documents: S22 with the delivery of ticket 07', async () => {
      const corrected = await trade.kitchen.api.sendCorrection('goods_receipt', DELIVERY, correctionOf(2, { 1: '370' }), await trade.stock.user());
      expect(corrected.status, answerText(corrected)).toBe(201);
      expect((await trade.api.waitForCosts(SHIFT.number)).costing.cost).toBe('629.4827586207');
      const before = [await read(), await trade.api.waitForCosts(SHIFT.number)];
      await trade.kitchen.recalculate();
      expect([await read(), await trade.api.waitForCosts(SHIFT.number)]).toEqual(before);
      const [entry] = await trade.stock.api.wholeAuditLog();
      expect(mappingOf(entry)).toMatchObject({ action: 'price_corrected' });
      expect(query(system.databaseContainer, 'select count(*) from rms.shift_versions')).toBe('3');
    });
  } finally {
    await iiko.close();
  }
});
