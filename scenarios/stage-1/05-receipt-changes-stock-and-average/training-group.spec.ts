import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { run } from '../../support/commands.js';
import { query, readRows, readTables, rolesOfServer } from '../../support/database.js';
import { databaseContainer, docker, removeProject } from '../../support/docker.js';
import { allowStarts } from '../../support/fixtures.js';
import { mappingOf, parseObject, parseObjects } from '../../support/json.js';
import { copyRows } from '../../support/old-database.js';
import { GUEST } from '../../support/sessions.js';
import { StockApi } from '../../support/stock-api.js';
import { CHICKEN, CREAM, EGG, expect, SCENARIO_ITEM, SCENARIO_WAREHOUSE, test } from '../../support/stock-system.js';
import { cleanEnvironment, createProjectName, findFreePorts } from '../../support/system.js';

/** What `pnpm group:create M` brings for the stock, and a database that is older than all of it. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

test('without a group every list is empty, and that is not an error', async ({ stock }) => {
  expect(stock.answersWithoutGroup).toMatchObject({
    // Nobody is there but the guest of the helpers, who has to be to ask anything at all.
    '/api/users': { status: 200, body: { users: [{ name: GUEST }] } },
    '/api/warehouses': { status: 200, body: { warehouses: [] } },
    '/api/stock-items': { status: 200, body: { stockItems: [] } },
    '/api/audit-log': { status: 200, body: { entries: [] } },
  });
});

test('group M has three people, goods in every unit and three warehouses without any stock', async ({ stock }) => {
  const users = (await stock.api.users()).map(({ name, position }) => ({ name, position }));
  expect(users).toHaveLength(3);
  expect(users).toEqual(
    expect.arrayContaining([
      { name: 'Анна Волкова', position: 'управляющий' },
      { name: 'Пётр Лебедев', position: 'помощник управляющего' },
      { name: 'Ольга Соколова', position: 'владелец' },
    ]),
  );

  const items = await stock.api.stockItems();
  expect(items.map(({ name, unit }) => ({ name, unit }))).toEqual(
    expect.arrayContaining([
      { name: CHICKEN, unit: 'kg' },
      { name: CREAM, unit: 'l' },
      { name: EGG, unit: 'piece' },
    ]),
  );
  expect(items.length, 'and a few more for the sauce').toBeGreaterThanOrEqual(5);
  for (const { name, unit } of items) expect(['kg', 'l', 'piece'], name).toContain(unit);
  expect(new Set(items.map(({ id }) => id)).size).toBe(items.length);

  const { body } = await stock.api.ask('/api/warehouses');
  const warehouses = parseObjects(JSON.stringify(mappingOf(body)['warehouses'] ?? null));
  const ownWarehouses = warehouses.filter(({ name }) => !String(name).startsWith(SCENARIO_WAREHOUSE));
  expect(ownWarehouses).toHaveLength(3);
  expect(new Set(ownWarehouses.map(({ venueName }) => venueName)).size, 'one in every venue').toBe(3);
  for (const { id, name } of await stock.api.warehouses()) {
    if (!name.startsWith(SCENARIO_WAREHOUSE)) expect(await stock.api.stock({ id, name })).toEqual([]);
  }
});

test('a second `group:create M` is refused and changes nothing', async ({ stock }) => {
  // The exchange with the till writes down the time of its last success every second.
  const read = () => Object.entries(readTables(stock.container)).filter(([name]) => !name.endsWith('.till_exchange'));
  const before = read();

  const { exitCode, output } = await stock.system.runCommand('group:create', 'M');

  expect(exitCode, output).not.toBe(0);
  expect(read()).toEqual(before);
});

/** The last migration before ticket 05. */
const LAST_OLD_MIGRATION = 2;
const OLD_NAME = 'ООО «Прежние данные»';

/**
 * Leaves a volume as `pnpm dev` left it before this ticket: tables of tickets 01-03 and the queue, all of them made by
 * the owner of the database. The container is gone, the data stays.
 */
async function prepareOldDatabase(directory: string, project: string, port: number): Promise<void> {
  const env = { ...cleanEnvironment(), COMPOSE_PROJECT_NAME: project, DATABASE_PORT: String(port) };
  const compose = async (...args: string[]) => {
    const { exitCode, output } = await run('docker', ['compose', ...args], { cwd: directory, env });
    expect(exitCode, output).toBe(0);
  };
  await compose('up', '--detach', '--wait', 'database');
  const container = databaseContainer(project);

  const folder = join(directory, 'apps/server/migrations');
  const { entries } = parseObject(readFileSync(join(folder, 'meta/_journal.json'), 'utf8'));
  query(
    container,
    'create schema drizzle; create table drizzle.__drizzle_migrations (id serial primary key, hash text not null, created_at bigint)',
  );
  for (const { tag, when } of parseObjects(JSON.stringify(entries)).slice(0, LAST_OLD_MIGRATION + 1)) {
    query(container, readFileSync(join(folder, `${String(tag)}.sql`), 'utf8'));
    query(container, `insert into drizzle.__drizzle_migrations (hash, created_at) values ('${String(tag)}', ${Number(when)})`);
  }
  query(container, `insert into rms.legal_entities (name) values ('${OLD_NAME}')`);

  const [user, database] = query(container, `select current_user, current_database()`).split('|');
  const password = docker('exec', container, 'printenv', 'POSTGRES_PASSWORD');
  const queue = `
    const { PgBoss } = await import('pg-boss');
    const boss = new PgBoss('postgres://${user}:${password}@127.0.0.1:${port}/${database}');
    await boss.start();
    await boss.stop();`;
  const server = join(directory, 'apps/server');
  const { exitCode, output } = await run('node', ['--input-type=module', '--eval', queue], { cwd: server });
  expect(exitCode, output).toBe(0);
  await compose('down');
}

test('a database from before this ticket keeps its data and goes on under the new role', async ({ checkout, launch, stock }) => {
  allowStarts(1);
  expect(stock.system.hasExited).toBe(false); // it has installed the packages of the checkout
  const project = createProjectName();
  const ports = await findFreePorts();
  try {
    await prepareOldDatabase(checkout.directory, project, ports.database);
  } catch (error) {
    removeProject(project);
    throw error;
  }

  const system = await launch({ project, ports, environment: { TRAINING_TILL_SHIFTS: 'none' } });
  await system.waitUntilReady();

  const container = system.databaseContainer;
  expect(query(container, 'select name from rms.legal_entities')).toBe(OLD_NAME);
  expect(await new StockApi(ports.server).warehouses()).toEqual([]);
  expect(rolesOfServer(container)).toEqual(['rms_app']);
  expect(system.output).not.toMatch(/permission denied|must be owner|42501|the queue reported an error/i);
});

/** The group as tickets 01-03 made it, a table before those that refer to it. */
const OLD_GROUP_TABLES = ['legal_entities', 'brands', 'venues', 'venue_brands', 'warehouses'].map((name) => `rms.${name}`);

/** Puts the structure of group M into another database, without people and goods. */
function copyOldGroup(from: string, to: string): void {
  for (const table of OLD_GROUP_TABLES) copyRows(from, to, table, ({ name }) => !String(name).startsWith(SCENARIO_WAREHOUSE));
}

test('`group:create M` brings people and goods to a group M from before this ticket, and to nothing else', async ({
  launch,
  stock,
}) => {
  allowStarts(1);
  const system = await launch({ environment: { TRAINING_TILL_SHIFTS: 'none' } });
  await system.waitUntilReady();
  const container = system.databaseContainer;
  const api = new StockApi(system.ports.server);

  await test.step('somebody else’s structure stays alone', async () => {
    query(container, `insert into rms.legal_entities (name) values ('${OLD_NAME}')`);
    const { exitCode, output } = await system.runCommand('group:create', 'M');
    expect(exitCode, output).not.toBe(0);
    // From the database: without people nobody could ask the server.
    expect(readRows(container, 'rms.users')).toEqual([]);
    expect(readRows(container, 'rms.stock_items')).toEqual([]);
    query(container, 'delete from rms.legal_entities');
  });

  await test.step('the old group gets what is missing', async () => {
    copyOldGroup(stock.container, container);
    const structure = OLD_GROUP_TABLES.map((table) => readRows(container, table));
    const { exitCode, output } = await system.runCommand('group:create', 'M');
    expect(exitCode, output).toBe(0);
    expect(await api.users(), 'the same people with the same ids').toEqual(await stock.api.users());
    // Other scenarios add items of their own to the shared system.
    const ofGroup = (await stock.api.stockItems()).filter(({ name }) => !name.startsWith(SCENARIO_ITEM));
    expect(await api.stockItems()).toEqual(ofGroup);
    expect(OLD_GROUP_TABLES.map((table) => readRows(container, table))).toEqual(structure);
  });

  await test.step('and then it is complete', async () => {
    const { exitCode, output } = await system.runCommand('group:create', 'M');
    expect(exitCode, output).not.toBe(0);
    expect(await api.users()).toHaveLength(3);
  });
});
