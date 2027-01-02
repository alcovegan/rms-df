import { Access, linkIn, newPhone, PASSWORD, PURCHASERS_OF_GROUP_C, TRAINING_PASSWORD, tokenOfReply, userOf } from '../../support/access.js';
import { query, type Row } from '../../support/database.js';
import { allowStarts } from '../../support/fixtures.js';
import { mappingOf } from '../../support/json.js';
import { addRows, copyRows, prepareOldDatabase } from '../../support/old-database.js';
import { answerOf, changeRole, forVenues, grantOf, NOT_ALLOWED, roleShownIn, signedInAs } from '../../support/roles.js';
import { expect, test } from '../../support/roles-system.js';
import { DEFAULT_POINT_OF_SALE } from '../../support/sales-system.js';
import { createProjectName, findFreePorts } from '../../support/system.js';
import type { DevSystem } from '../../support/system.js';

/** A database from before this ticket, and the training groups. */
test.describe.configure({ mode: 'default', timeout: 300_000 });

const MIGRATIONS_BEFORE = 15;
const QUIET = { TRAINING_TILL_SHIFTS: 'none' };
const GROUP_TABLES = ['legal_entities', 'cities', 'brands', 'venues', 'venue_brands', 'warehouses', 'users', 'stock_items', 'dishes', 'dish_prices', 'points_of_sale', 'dish_matches', 'recipes', 'recipe_ingredients', 'suppliers', 'agreed_prices'].map((name) => `rms.${name}`);
const id = (number: number) => `01990000-0000-4000-8000-0000000019${String(number).padStart(2, '0')}`;

test('after the update nobody has a role: the owner sees everything as before, everybody else nothing until one is given', async ({ checkout, launch, stock }) => {
  allowStarts(1);
  expect(stock.system.hasExited).toBe(false); // it has installed the packages of the checkout
  const [project, ports] = [createProjectName(), await findFreePorts()];
  const [legal, city, venue, warehouse, owner, manager] = [id(1), id(2), id(3), id(4), id(5), id(6)];
  const phone = newPhone();
  await prepareOldDatabase({
    directory: checkout.directory,
    project,
    port: ports.database,
    migrations: MIGRATIONS_BEFORE,
    fill: (container) => {
      addRows(container, 'rms.legal_entities', [{ id: legal, name: 'ООО «Прежнее»' }]);
      addRows(container, 'rms.cities', [{ id: city, name: 'Старгород' }]);
      addRows(container, 'rms.venues', [{ id: venue, name: 'Кафе у дома', city_id: city, address: 'ул. Старая, 1' }]);
      addRows(container, 'rms.warehouses', [{ id: warehouse, name: 'Склад', venue_id: venue, legal_entity_id: legal }]);
      addRows(container, 'rms.users', [{ id: owner, name: 'Вера Прежняя', position: 'владелец' }, { id: manager, name: 'Анна Прежняя', position: 'управляющий' }]);
      addRows(container, 'rms.user_access', [{ user_id: owner, phone: null, is_owner: true }, { user_id: manager, phone, is_owner: false }]);
    },
  });
  const system = await launch({ project, ports, environment: QUIET });
  await system.waitUntilReady();
  const access = new Access(system);
  expect(access.count('rms.user_roles')).toBe(0);
  const invited = await system.runCommand('owner:invite', 'Вера Прежняя', newPhone());
  expect(invited.exitCode, invited.output).toBe(0);
  const vera = tokenOfReply(await access.accept(linkIn(invited.output).token, PASSWORD));
  expect(await grantOf(access, vera)).toMatchObject({ role: 'owner' });
  for (const path of ['/api/morning', `/api/warehouses/${warehouse}/stock`, '/api/audit-log', '/api/users', '/api/structure']) {
    expect.soft((await access.call('GET', path, { token: vera })).status, path).toBe(200);
  }
  const anna = await access.accept((await access.invite(manager, vera)).token, PASSWORD);
  expect(userOf(anna)['access']).toBeNull();
  const token = tokenOfReply(anna);
  for (const path of ['/api/morning', `/api/warehouses/${warehouse}/stock`, '/api/audit-log', '/api/users']) {
    expect.soft(answerOf(await access.call('GET', path, { token })), path).toEqual(NOT_ALLOWED);
  }
  await changeRole(access, { id: manager, name: 'Анна Прежняя', position: 'управляющий', phone }, forVenues('manager', { id: venue }), null);
  expect((await access.call('GET', `/api/warehouses/${warehouse}/stock`, { token })).status).toBe(200);
});

/** The role and the names of its places of everybody of a group, by the name of the person up to the first space. */
async function rolesOfGroup(access: Access): Promise<Record<string, unknown>> {
  const users = await access.users();
  const names = (places: unknown) => (Array.isArray(places) ? places.map((place) => String(mappingOf(place)['name'])) : []);
  return Object.fromEntries(
    users.map((user) => {
      const inShort = (one: unknown) => {
        const role = mappingOf(one);
        return [role['role'], role['wholeGroup'], names(role['cities']), names(role['venues'])];
      };
      // Since ticket 20 somebody of the group С has two roles: then there is a list of them.
      const shown = roleShownIn(user);
      const told = shown === null ? null : Array.isArray(shown) ? shown.map(inShort) : inShort(shown);
      return [String(user['name']).split(' ')[0] ?? '', told];
    }),
  );
}

async function created(launch: (options: { environment: Record<string, string> }) => Promise<DevSystem>, letter: 'M' | 'C'): Promise<{ readonly system: DevSystem; readonly access: Access }> {
  const system = await launch({ environment: QUIET });
  await system.waitUntilReady();
  const { exitCode, output } = await system.runCommand('group:create', letter);
  expect(exitCode, output).toBe(0);
  return { system, access: new Access(system) };
}

const OF_C = {
  Глеб: ['manager', false, ['Лесногорье'], []],
  Дарья: ['manager', false, [], ['Самовар на Заречной']],
  Егор: ['assistant_manager', false, [], ['Самовар на Вокзальной']],
  Зоя: ['purchasing_manager', false, ['Лесногорье'], []],
  Игорь: ['buyer', false, ['Лесногорье'], []],
};

test('the training groups come with their roles, and the two who buy for a city sign in like everybody', async ({ launch }) => {
  allowStarts(2);
  const m = await created(launch, 'M');
  expect(await rolesOfGroup(m.access)).toMatchObject({
    Анна: ['manager', false, [], ['Пицца на Речной']],
    Пётр: ['assistant_manager', false, [], ['Пицца на Речной']],
    Ольга: ['owner', true, [], []],
  });
  const c = await created(launch, 'C');
  expect(await rolesOfGroup(c.access)).toMatchObject(OF_C);
  const users = await c.access.users();
  const buyers = users.filter(({ name }) => PURCHASERS_OF_GROUP_C.includes(String(name)));
  expect(buyers.map(({ name, position, phone, id: user }) => [name, position, phone, String(user).slice(-6)])).toEqual(
    expect.arrayContaining([['Зоя Орлова', 'менеджер по закупкам', '+70000000205', '010505'], ['Игорь Лапин', 'закупщик', '+70000000206', '010506']]),
  );
  for (const { phone } of buyers) await signedInAs(c.access, String(phone), TRAINING_PASSWORD);
});

test('a group of the version before is completed with roles by `--if-missing`, and a role that was taken or changed is left so', async ({ checkout, launch, stock }) => {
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
  const complete = async () => {
    const { exitCode, output } = await system.runCommand('group:create', 'M', '--if-missing');
    expect(exitCode, output).toBe(0);
  };
  await complete();
  const pizza = ['Пицца на Речной'];
  expect(await rolesOfGroup(access)).toMatchObject({ Анна: ['manager', false, [], pizza], Пётр: ['assistant_manager', false, [], pizza] });

  const users = await access.users();
  const known = (first: string) => {
    const found = users.find(({ name }) => String(name).startsWith(first));
    if (!found) throw new Error(`There is no ${first}`);
    return { id: String(found['id']), name: String(found['name']), position: String(found['position']), phone: String(found['phone']) };
  };
  const venue = { id: query(access.container, `select id from rms.venues where name = 'Пицца на Речной'`) };
  await changeRole(access, known('Анна'), null, forVenues('manager', venue));
  await changeRole(access, known('Пётр'), forVenues('manager', venue), forVenues('assistant_manager', venue));
  await complete();
  expect(await rolesOfGroup(access)).toMatchObject({ Анна: null, Пётр: ['manager', false, [], pizza] });
});
