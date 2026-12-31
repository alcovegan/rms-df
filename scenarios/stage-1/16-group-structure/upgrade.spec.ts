import { query, readTables, type Row, type Tables } from '../../support/database.js';
import { allowStarts } from '../../support/fixtures.js';
import { addRows, copyRows, prepareOldDatabase } from '../../support/old-database.js';
import { StockApi } from '../../support/stock-api.js';
import { expect, test } from '../../support/stock-system.js';
import { StructureApi } from '../../support/structure-api.js';
import { createProjectName, findFreePorts } from '../../support/system.js';

/** A database from before this ticket: a venue had the name of its city, typed each time anew. */
test.describe.configure({ mode: 'default', timeout: 120_000 });

const MIGRATIONS_BEFORE = 13;
const QUIET = { TRAINING_TILL_SHIFTS: 'none' };

function comparable(tables: Tables): Tables {
  return Object.fromEntries(
    Object.entries(tables)
      .filter(([name]) => !/till_exchange|\.cities$|drizzle/.test(name))
      .map(([name, rows]) => [name, rows.map(({ city: _city, city_id: _cityId, ...row }: Row) => (name === 'rms.venues' ? row : { ...row, ...(_city === undefined ? {} : { city: _city }) }))]),
  );
}

const id = (number: number) => `01990000-0000-4000-8000-0000000016${String(number).padStart(2, '0')}`;
/** Three cities, each written in several ways, and two venues and two warehouses that are called alike. */
const CITIES = [['Приозёрск', 'приозерск', ' ПРИОЗЁРСК '], ['Верхний  Яр', 'верхний яр '], ['Яр']] as const;
const SPELLINGS = CITIES.flat();

/** Ten kilograms for 340 in the first warehouse, as the server of then has written them down. */
function writeOldReceipt(container: string): void {
  const [author, item, document] = [id(91), id(92), id(93)];
  addRows(container, 'rms.users', [{ id: author, name: 'Анна Прежняя', position: 'управляющий' }]);
  addRows(container, 'rms.stock_items', [{ id: item, name: 'Мука прежняя', unit: 'kg' }]);
  addRows(container, 'rms.documents', [{ id: document, kind: 'goods_receipt' }]);
  const at = new Date(Date.now() - 24 * 3_600_000).toISOString();
  addRows(container, 'rms.document_versions', [{ id: document, document_id: document, version: 1, warehouse_id: id(20), author_id: author, answered_stock: [], happened_at: at, recorded_at: at, is_off_agreement: false }]);
  addRows(container, 'rms.document_lines', [{ document_version_id: document, line_number: 1, stock_item_id: item, quantity: 10, price: 340 }]);
  addRows(container, 'rms.stock_balances', [{ warehouse_id: id(20), stock_item_id: item, quantity: 10, cost: 3400 }]);
}

test('the upgrade makes one city of every different text and leaves everything else as it was, double names too', async ({ checkout, launch, stock }) => {
  allowStarts(1);
  expect(stock.system.hasExited).toBe(false); // it has installed the packages of the checkout
  const [project, ports] = [createProjectName(), await findFreePorts()];
  let before: Tables = {};
  await prepareOldDatabase({
    directory: checkout.directory,
    project,
    port: ports.database,
    migrations: MIGRATIONS_BEFORE,
    fill: (container) => {
      addRows(container, 'rms.legal_entities', [{ id: id(90), name: 'ООО «Прежнее»' }]);
      addRows(container, 'rms.venues', SPELLINGS.map((city, index) => ({ id: id(index), name: index < 2 ? 'Кафе у дома' : `Кафе ${index}`, city, address: `ул. Старая, ${index}` })));
      addRows(container, 'rms.warehouses', SPELLINGS.map((_city, index) => ({ id: id(20 + index), name: index < 2 ? 'Склад' : `Склад ${index}`, venue_id: id(index), legal_entity_id: id(90) })));
      writeOldReceipt(container);
      before = comparable(readTables(container));
    },
  });
  const system = await launch({ project, ports, environment: QUIET });
  await system.waitUntilReady();
  const container = system.databaseContainer;
  expect(comparable(readTables(container))).toMatchObject(before);
  const { cities, venues } = await new StructureApi(ports.server).structure();
  expect(cities).toHaveLength(CITIES.length);
  const tidy = (text: string) => text.trim().replaceAll(/ +/g, ' ');
  for (const [first, spellings] of CITIES.entries()) {
    const ids = new Set(spellings.map((spelling) => venues.find((venue) => venue.id === id(SPELLINGS.indexOf(spelling)))?.cityId));
    expect(ids.size, `city ${first}`).toBe(1);
    expect(spellings.map(tidy), 'as one of them typed it, without the extra spaces').toContain(cities.find((city) => ids.has(city.id))?.name);
  }
  expect(query(container, `select count(*) from information_schema.columns where table_schema = 'rms' and table_name = 'venues' and column_name = 'city'`)).toBe('0');
  const api = new StockApi(ports.server);
  expect((await api.warehouses()).filter(({ name }) => name === 'Склад')).toHaveLength(2);
  expect(await api.stock({ id: id(20), name: 'Склад' })).toMatchObject([{ quantity: '10', cost: '3400' }]);
});

test('`group:create M` completes a group M of an earlier version, whose city has become an entry', async ({ checkout, launch, stock }) => {
  allowStarts(1);
  const [project, ports] = [createProjectName(), await findFreePorts()];
  let before: Tables = {};
  const tables = ['rms.legal_entities', 'rms.brands', 'rms.venues', 'rms.venue_brands', 'rms.warehouses'];
  await prepareOldDatabase({
    directory: checkout.directory,
    project,
    port: ports.database,
    migrations: MIGRATIONS_BEFORE,
    fill: (container) => {
      for (const table of tables) copyRows(stock.container, container, table, (row) => String(row['id'] ?? row['venue_id']).startsWith('019b7000-'));
      before = comparable(readTables(container));
    },
  });
  const system = await launch({ project, ports, environment: QUIET });
  await system.waitUntilReady();
  const { exitCode, output } = await system.runCommand('group:create', 'M');
  expect(exitCode, output).toBe(0);
  const after = comparable(readTables(system.databaseContainer));
  for (const table of tables) expect(after[table], table).toEqual(before[table]);
  const { cities, venues } = await new StructureApi(ports.server).structure();
  expect(cities.map(({ name }) => name)).toEqual(['Приозёрск']);
  expect(venues).toHaveLength(3);
  expect(await new StockApi(ports.server).users()).toHaveLength(3);
});
