import { Access, linkIn, newPhone, PASSWORD, ADDED_TO_GROUP_C, ADDITIONS_TO_GROUP_C, TRAINING_PASSWORD, tokenOfReply } from '../../support/access.js';
import { query, readRows, type Row } from '../../support/database.js';
import { allowStarts } from '../../support/fixtures.js';
import { addRows, copyRows, prepareOldDatabase } from '../../support/old-database.js';
import { DEFAULT_POINT_OF_SALE } from '../../support/sales-system.js';
import { StockApi } from '../../support/stock-api.js';
import { expect, test } from '../../support/access-system.js';
import { OLGA } from '../../support/stock-system.js';
import { createProjectName, findFreePorts } from '../../support/system.js';

/** A database from before this ticket, and the training groups. */
test.describe.configure({ mode: 'default', timeout: 180_000 });

const MIGRATIONS_BEFORE = 14;
const QUIET = { TRAINING_TILL_SHIFTS: 'none' };
const TRAINING_NUMBER = /^\+7000000\d{4}$/;
const GROUP_TABLES = ['legal_entities', 'cities', 'brands', 'venues', 'venue_brands', 'warehouses', 'users', 'stock_items', 'dishes', 'dish_prices', 'points_of_sale', 'dish_matches', 'recipes', 'recipe_ingredients', 'suppliers', 'agreed_prices'].map((name) => `rms.${name}`);

const id = (number: number) => `01990000-0000-4000-8000-0000000018${String(number).padStart(2, '0')}`;

/** An owner, a manager and what the manager has received. */
function writeOldData(container: string): void {
  const [legal, city, venue, warehouse, owner, manager, item, document] = [id(1), id(2), id(3), id(4), id(5), id(6), id(7), id(8)];
  addRows(container, 'rms.legal_entities', [{ id: legal, name: 'ООО «Прежнее»' }]);
  addRows(container, 'rms.cities', [{ id: city, name: 'Старгород' }]);
  addRows(container, 'rms.venues', [{ id: venue, name: 'Кафе у дома', city_id: city, address: 'ул. Старая, 1' }]);
  addRows(container, 'rms.warehouses', [{ id: warehouse, name: 'Склад', venue_id: venue, legal_entity_id: legal }]);
  addRows(container, 'rms.users', [{ id: owner, name: 'Вера Прежняя', position: 'владелец' }, { id: manager, name: 'Анна Прежняя', position: 'управляющий' }]);
  addRows(container, 'rms.stock_items', [{ id: item, name: 'Мука прежняя', unit: 'kg' }]);
  addRows(container, 'rms.documents', [{ id: document, kind: 'goods_receipt' }]);
  const at = new Date(Date.now() - 24 * 3_600_000).toISOString();
  addRows(container, 'rms.document_versions', [{ id: document, document_id: document, version: 1, warehouse_id: warehouse, author_id: manager, answered_stock: [], happened_at: at, recorded_at: at, is_off_agreement: false }]);
  addRows(container, 'rms.document_lines', [{ document_version_id: document, line_number: 1, stock_item_id: item, quantity: 10, price: 340 }]);
  addRows(container, 'rms.audit_log', [
    { user_id: manager, action: 'goods_receipt_recorded', document_id: document, content: { warehouseName: 'Склад', happenedAt: at, purchase: null, lines: [{ stockItemId: item, name: 'Мука прежняя', unit: 'kg', quantity: '10', price: '340' }] } },
  ]);
  addRows(container, 'rms.stock_balances', [{ warehouse_id: warehouse, stock_item_id: item, quantity: 10, cost: 3400 }]);
}

test('after the update everybody and everything is there, nobody can sign in, and the owner lets the others in by the command', async ({ checkout, launch, stock }) => {
  allowStarts(1);
  expect(stock.system.hasExited).toBe(false); // it has installed the packages of the checkout
  const [project, ports] = [createProjectName(), await findFreePorts()];
  const tables = ['rms.users', 'rms.warehouses', 'rms.documents', 'rms.document_versions', 'rms.document_lines', 'rms.stock_balances'];
  let before: (readonly Row[])[] = [];
  await prepareOldDatabase({
    directory: checkout.directory,
    project,
    port: ports.database,
    migrations: MIGRATIONS_BEFORE,
    fill: (container) => {
      writeOldData(container);
      before = tables.map((table) => readRows(container, table));
    },
  });
  const system = await launch({ project, ports, environment: QUIET });
  await system.waitUntilReady();
  const access = new Access(system);
  expect(tables.map((table) => readRows(access.container, table))).toEqual(before);
  expect(readRows(access.container, 'rms.user_access')).toEqual([{ user_id: id(5), phone: null, is_owner: true }]);
  expect(readRows(access.container, 'rms.user_passwords')).toEqual([]);

  const phone = newPhone();
  const { exitCode, output } = await system.runCommand('owner:invite', 'Вера Прежняя', phone);
  expect(exitCode, output).toBe(0);
  const owner = tokenOfReply(await access.accept(linkIn(output).token, PASSWORD));
  const users = await access.users(owner);
  expect(users.map(({ name, phone: number, access: way }) => [name, number, way])).toEqual([['Анна Прежняя', null, 'none'], ['Вера Прежняя', phone, 'active']]);
  const its = newPhone();
  const seen = { name: 'Анна Прежняя', position: 'управляющий', phone: null };
  expect((await access.call('PUT', `/api/users/${id(6)}`, { token: owner, body: { ...seen, phone: its, seen } })).status).toBe(200);
  const manager = tokenOfReply(await access.accept((await access.invite(id(6), owner)).token, PASSWORD));
  // Ticket 19: the update gives nobody a role, and what follows is about what is there.
  await access.makeOwner(id(6));
  const stockRows = await access.call('GET', `/api/warehouses/${id(4)}/stock`, { token: manager });
  expect(stockRows.body).toMatchObject({ items: [{ name: 'Мука прежняя' }] });
  expect((await access.journal(manager)).find(({ documentId }) => documentId === id(8))?.['userName']).toBe('Анна Прежняя');
});

interface TrainingPerson {
  readonly name: string;
  readonly phone: string;
}

async function trainingPeople(access: Access): Promise<TrainingPerson[]> {
  const users = await access.users();
  return users.map((user) => ({ name: String(user['name']), phone: String(user['phone']) }));
}

test('everybody of the groups М and С has a number that cannot exist, different in both, and the password `rms-training`', async ({ launch }) => {
  allowStarts(2);
  const numbers: string[] = [];
  for (const [letter, count] of [['M', 3], ['C', 4]] as const) {
    const system = await launch({ environment: QUIET });
    await system.waitUntilReady();
    const { exitCode, output } = await system.runCommand('group:create', letter);
    expect(exitCode, output).toBe(0);
    const access = new Access(system);
    const people = await trainingPeople(access);
    // Tickets 19 and 20 add people to the group С and nobody to М.
    const added = people.map(({ name }) => name).filter((name) => ADDED_TO_GROUP_C.includes(name));
    expect(letter === 'C' ? ADDITIONS_TO_GROUP_C : [[]]).toContainEqual(added.toSorted((one, other) => one.localeCompare(other, 'ru')));
    expect(people).toHaveLength(count + added.length);
    for (const { name, phone } of people) {
      expect(phone, name).toMatch(TRAINING_NUMBER);
      expect((await access.signIn(phone, TRAINING_PASSWORD)).status, name).toBe(200);
    }
    expect(query(access.container, 'select count(*) from rms.user_access where is_owner')).toBe('1');
    numbers.push(...people.map(({ phone }) => phone));
    system.destroy();
  }
  expect(new Set(numbers).size).toBe(numbers.length);
});

test('a group М of the version before is completed with numbers, passwords and the owner, and a password of one’s own stays', async ({ checkout, launch, stock }) => {
  allowStarts(1);
  const [project, ports] = [createProjectName(), await findFreePorts()];
  await prepareOldDatabase({
    directory: checkout.directory,
    project,
    port: ports.database,
    migrations: MIGRATIONS_BEFORE,
    fill: (container) => {
      const isOfGroup = (row: Row) => {
        const own = row['id'] ?? row['recipe_id'] ?? row['dish_id'] ?? row['venue_id'];
        return String(own).startsWith('019b7000-') || own === DEFAULT_POINT_OF_SALE;
      };
      for (const table of GROUP_TABLES) copyRows(stock.container, container, table, isOfGroup);
    },
  });
  const system = await launch({ project, ports, environment: QUIET });
  await system.waitUntilReady();
  const access = new Access(system);
  const own = newPhone();
  const invited = await system.runCommand('owner:invite', OLGA, own);
  expect(invited.exitCode, invited.output).toBe(0);
  expect((await access.accept(linkIn(invited.output).token, PASSWORD)).status).toBe(200);

  const completed = await system.runCommand('group:create', 'M');
  expect(completed.exitCode, completed.output).toBe(0);

  expect((await access.signIn(own, PASSWORD)).status, 'her number and password').toBe(200);
  expect((await access.signIn(own, TRAINING_PASSWORD)).status).toBe(401);
  const others = (await trainingPeople(access)).filter(({ name }) => name !== OLGA);
  expect(others).toHaveLength(2);
  for (const { name, phone } of others) {
    expect(phone, name).toMatch(TRAINING_NUMBER);
    expect((await access.signIn(phone, TRAINING_PASSWORD)).status, name).toBe(200);
  }
  const ofGroup = async (api: StockApi) => (await api.users()).map(({ id: user }) => user).filter((user) => user.startsWith('019b7000-')).toSorted();
  expect(await ofGroup(new StockApi(ports.server)), 'the same people, nobody twice').toEqual(await ofGroup(stock.api));
  expect(query(access.container, 'select count(*) from rms.users')).toBe('3');
  expect(query(access.container, 'select count(*) from rms.user_access where is_owner')).toBe('1');
});
