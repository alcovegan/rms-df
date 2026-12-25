import { query, readRows, readTables } from '../../support/database.js';
import { connectTill } from '../../support/exchange.js';
import { allowStarts } from '../../support/fixtures.js';
import { mappingOf, parseObjects } from '../../support/json.js';
import { cookingOf, correctionOf, costOf, dayAfter, type Preparation, recipeOf, take } from '../../support/kitchen-api.js';
import { answerText, DRESSING, expect, GARLIC_OIL, Kitchen, OLIVE_OIL, SAUCE, test } from '../../support/kitchen-system.js';
import { copyRows, prepareOldDatabase } from '../../support/old-database.js';
import { minutesAgo } from '../../support/stock-api.js';
import { SCENARIO_ITEM, StockSystem } from '../../support/stock-system.js';
import { createProjectName, findFreePorts } from '../../support/system.js';

/** What `pnpm group:create M` brings for the kitchen, and a database of ticket 05 that goes on with it. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

async function groupPreparations(kitchen: Kitchen): Promise<Preparation[]> {
  return (await kitchen.api.preparations()).filter(({ name }) => !name.startsWith(SCENARIO_ITEM));
}

test('group M has three preparations, two of them with a recipe since the first of January', async ({ kitchen, stock }) => {
  const recipe = { validFrom: '2026-01-01', recordedAt: expect.stringMatching(/^2026-01-01T00:00:00(\.0+)?Z$/) as unknown, userName: 'Ольга Соколова' };
  const ingredient = (name: string, unit: string, quantity: string) => ({ name, unit, quantity, kind: 'goods' });
  const preparations = await groupPreparations(kitchen);
  expect(preparations).toMatchObject([
    { name: DRESSING, unit: 'kg', recipes: [] },
    { name: SAUCE, unit: 'kg', recipes: [{ ...recipe, output: '2' }] },
    { name: GARLIC_OIL, unit: 'l', recipes: [{ ...recipe, output: '1' }] },
  ]);
  const [, sauce, garlicOil] = preparations.map(({ recipes }) => recipes[0]?.ingredients);
  expect(sauce, 'by name').toMatchObject([
    ingredient('Горчица дижонская', 'kg', '0.1'),
    ingredient(OLIVE_OIL, 'l', '1.2'),
    ingredient('Сок лимонный', 'l', '0.2'),
    ingredient('Сыр пармезан', 'kg', '0.1'),
    ingredient('Яйцо', 'piece', '10'),
  ]);
  expect(garlicOil).toMatchObject([ingredient(OLIVE_OIL, 'l', '1'), ingredient('Чеснок', 'kg', '0.15')]);

  expect(stock.answersWithoutGroup['/api/preparations'], 'without a group nobody has anything to cook').toMatchObject({
    status: 200,
    body: { today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) as unknown, preparations: [] },
  });
});

/** Ticket 05 ended with the fifth migration. */
const MIGRATIONS_OF_TICKET_05 = 5;
const FIXED_ID = /^019b7000-/;
/** A table before those that refer to it. */
const GROUP_TABLES = ['legal_entities', 'brands', 'venues', 'venue_brands', 'warehouses', 'users', 'stock_items'].map((name) => `rms.${name}`);
const PREPARATIONS = [SAUCE, GARLIC_OIL, DRESSING];

const OLD_WAREHOUSE = 'Склад пиццы на Речной';
const OPENING = '01990000-0000-4000-8000-000000000001';
const RECEIPT = '01990000-0000-4000-8000-000000000002';
/** What the opening balance and the receipt brought: two times 2 l of oil, 250 a litre on average. */
const OLD_LINES = [
  [OPENING, 1, OLIVE_OIL, 2, 240],
  [OPENING, 2, 'Яйцо', 30, 12],
  [OPENING, 3, 'Сыр пармезан', 1, 1000],
  [OPENING, 4, 'Горчица дижонская', 1, 300],
  [OPENING, 5, 'Сок лимонный', 1, 250],
  [RECEIPT, 1, OLIVE_OIL, 2, 260],
] as const;

/** Group M as ticket 05 made it, taken from a new one, and two documents the way the server wrote them down then. */
function fillLikeTicket05(from: string, container: string): void {
  for (const table of GROUP_TABLES) {
    copyRows(from, container, table, (row) => {
      const [id, name] = [row['id'] ?? row['venue_id'], String(row['name'])];
      return FIXED_ID.test(String(id)) && !PREPARATIONS.includes(name);
    });
  }
  const lines = OLD_LINES.map(([id, number, name, quantity, price]) => `('${id}'::uuid, ${number}, '${name}', ${quantity}::numeric, ${price}::numeric)`);
  const brought = `(select brought.*, i.id as item, i.unit from (values ${lines.join(', ')}) as brought (document, line, name, quantity, price) join rms.stock_items i using (name))`;
  const warehouse = `(select id from rms.warehouses where name = '${OLD_WAREHOUSE}')`;
  const author = '(select id from rms.users order by id limit 1)';
  for (const [id, kind, happened] of [[OPENING, 'stocktake', '3 days'], [RECEIPT, 'goods_receipt', '2 days']] as const) {
    query(
      container,
      `insert into rms.documents (id, kind) values ('${id}', '${kind}');
       insert into rms.document_versions (id, document_id, version, warehouse_id, happened_at, recorded_at, author_id, answered_stock)
         select '${id}', '${id}', 1, ${warehouse}, now() - interval '${happened}', now() - interval '${happened}', ${author}, '[]';
       insert into rms.document_lines (document_version_id, line_number, stock_item_id, quantity, price)
         select document, line, item, quantity, price from ${brought} b where document = '${id}';
       insert into rms.audit_log (user_id, action, document_id, content)
         select ${author}, '${kind}_recorded', '${id}', jsonb_build_object(
           'warehouseName', (select name from rms.warehouses where id = ${warehouse}),
           'happenedAt', (select to_char(happened_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') from rms.document_versions where id = '${id}'),
           'lines', jsonb_agg(jsonb_build_object('stockItemId', item, 'name', name, 'unit', unit, 'quantity', quantity::text, 'price', price::text) order by line))
         from ${brought} b where document = '${id}'`,
    );
  }
  query(
    container,
    `insert into rms.stock_balances (warehouse_id, stock_item_id, quantity, cost)
     select ${warehouse}, item, sum(quantity), sum(quantity * price) from ${brought} b group by item`,
  );
}

const DAY_MS = 24 * 3_600_000;
/** It is always another day there than in Moscow or in UTC for more than half of the time. */
const FAR_TIME_ZONE = 'Pacific/Kiritimati';
const FAR_OFFSET = '+14:00';

test('a database of ticket 05 with documents gets what is missing, once, and goes on in the time zone of its till', async ({
  checkout,
  kitchen,
  launch,
  stock,
}) => {
  allowStarts(1);
  expect(stock.system.hasExited).toBe(false); // it has installed the packages of the checkout
  const [project, ports] = [createProjectName(), await findFreePorts()];
  await prepareOldDatabase({
    directory: checkout.directory,
    project,
    port: ports.database,
    migrations: MIGRATIONS_OF_TICKET_05,
    fill: (container) => fillLikeTicket05(stock.container, container),
  });
  const system = await launch({
    project,
    ports,
    nodeClockOffsetMs: 3 * DAY_MS,
    environment: { TRAINING_TILL_SHIFTS: 'none', TILL_TIME_ZONE: FAR_TIME_ZONE },
  });
  await system.waitUntilReady();
  const oldStock = new StockSystem(system, connectTill(ports, checkout.directory), {});
  const old = new Kitchen(oldStock);
  const warehouse = (await oldStock.api.warehouses()).find(({ name }) => name === OLD_WAREHOUSE);
  if (!warehouse) throw new Error('The old group has its warehouses');
  const read = async () => ({ rows: await oldStock.api.stock(warehouse), entries: await oldStock.api.wholeAuditLog() });
  /** The exchange with the till writes down the time of its last success. */
  const readAll = () => Object.entries(readTables(system.databaseContainer)).filter(([name]) => !name.endsWith('.till_exchange'));

  await test.step('the migrations change neither the documents nor the stock nor the log', async () => {
    const { rows, entries } = await read();
    expect(rows.map(({ name, quantity, cost }) => `${name}: ${quantity} for ${cost}`)).toEqual([
      'Горчица дижонская: 1 for 300',
      'Масло оливковое: 4 for 1000',
      'Сок лимонный: 1 for 250',
      'Сыр пармезан: 1 for 1000',
      'Яйцо: 30 for 360',
    ]);
    expect(entries).toMatchObject([
      { documentId: RECEIPT, action: 'goods_receipt_recorded', warehouseName: warehouse.name, lines: [{ name: OLIVE_OIL, quantity: '2', price: '260' }] },
      { documentId: OPENING, action: 'stocktake_recorded' },
    ]);
    const { body } = await oldStock.api.ask('/api/stock-items');
    expect(new Set(parseObjects(JSON.stringify(mappingOf(body)['stockItems'])).map(({ kind }) => kind)), 'what was there is goods').toEqual(new Set(['goods']));
    expect(await old.api.preparations()).toEqual([]);
  });

  await test.step('the command adds the preparations and their recipes, the same as in a new group', async () => {
    const [before, structure] = [await read(), GROUP_TABLES.slice(0, -1).map((table) => readRows(system.databaseContainer, table))];
    const { exitCode, output } = await system.runCommand('group:create', 'M');
    expect(exitCode, output).toBe(0);
    expect(await old.api.preparations()).toEqual(await groupPreparations(kitchen));
    const isOfGroup = ({ id }: { readonly id: string }) => FIXED_ID.test(id);
    expect(await oldStock.api.stockItems()).toEqual((await stock.api.stockItems()).filter(isOfGroup));
    expect(await read(), 'neither the stock nor the log has changed').toEqual(before);
    expect(GROUP_TABLES.slice(0, -1).map((table) => readRows(system.databaseContainer, table))).toEqual(structure);
  });

  await test.step('a complete group is refused and not touched', async () => {
    const before = readAll();
    const { exitCode, output } = await system.runCommand('group:create', 'M');
    expect(exitCode, output).not.toBe(0);
    expect(readAll()).toEqual(before);
  });

  await test.step('the old goods become sauce, and the price of an old receipt can be corrected', async () => {
    const { id, name, recipes } = await old.preparationNamed(SAUCE);
    const [recipe] = recipes;
    if (!recipe) throw new Error('The sauce has a recipe');
    const answer = await old.cook(warehouse, { ...recipe, preparationId: id }, '2');
    expect(costOf(answer)).toBe('600');
    const user = await oldStock.user();
    const corrected = await old.api.sendCorrection('goods_receipt', RECEIPT, correctionOf(1, { 1: '280' }), user);
    expect(corrected.status, answerText(corrected)).toBe(201);
    // 4 l for 1040 make 260 a litre.
    const rows = await old.rows(warehouse);
    expect(rows.get(id), name).toMatchObject({ quantity: '2', cost: '612', averagePrice: '306' });
    await old.recalculate();
    expect(await old.rows(warehouse)).toEqual(rows);
  });

  await test.step('today comes from the clock of the database, and a day begins at midnight where the till stands', async () => {
    const { id } = await old.preparationNamed(DRESSING);
    const oil = await oldStock.item(OLIVE_OIL);
    const user = await oldStock.user();
    const today = await old.api.today();
    const cook = async (validFrom: string, happenedAt: string) => {
      const recipe = await old.record(recipeOf({ id, name: DRESSING }, '1', [take(oil, '0.01')], { validFrom }));
      const { status, body } = await old.api.sendCooking(cookingOf(warehouse, recipe, '1', { happenedAt }), user);
      return status === 201 ? 'cooked' : body;
    };
    // Node lives three days ahead here. The days are recorded backwards, so every recipe is the first one.
    expect(await cook(dayAfter(today, 1), minutesAgo(0)), 'tomorrow has not begun').toEqual({ error: 'no_recipe' });
    expect(await cook(today, minutesAgo(0)), 'today has').toBe('cooked');
    const day = dayAfter(today, -1);
    const midnight = Date.parse(`${day}T00:00:00${FAR_OFFSET}`);
    expect(await cook(day, new Date(midnight - 1).toISOString())).toEqual({ error: 'no_recipe' });
    expect(await cook(day, new Date(midnight).toISOString())).toBe('cooked');
  });
});
