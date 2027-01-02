import { Access, linkIn, newPhone, PASSWORD, SEVERAL_ROLES_OF_GROUP_C, TRAINING_PASSWORD, tokenOfReply } from '../../support/access.js';
import { query } from '../../support/database.js';
import { allowStarts } from '../../support/fixtures.js';
import { addRows, prepareOldDatabase } from '../../support/old-database.js';
import { forCities, forVenues, shownRole, signedInAs } from '../../support/roles.js';
import { accessOfRoles, changeRoles, highestOf, levelsAt, rolesInList } from '../../support/several-roles.js';
import { expect, test } from '../../support/several-roles-system.js';
import { createProjectName, findFreePorts, type DevSystem } from '../../support/system.js';

/** A database from before this ticket, and the training group С. */
test.describe.configure({ mode: 'default', timeout: 300_000 });

const MIGRATIONS_BEFORE = 16;
const QUIET = { TRAINING_TILL_SHIFTS: 'none' };
const id = (number: number) => `01990000-0000-4000-8000-0000000020${String(number).padStart(2, '0')}`;

test('after the update everybody has the role and the places that they had, and can get a second one', async ({ checkout, launch, stock }) => {
  allowStarts(1);
  expect(stock.system.hasExited).toBe(false); // it has installed the packages of the checkout
  const [project, ports] = [createProjectName(), await findFreePorts()];
  const [legal, city, venue, warehouse, owner, manager, buyer] = [id(1), id(2), id(3), id(4), id(5), id(6), id(7)];
  const [ofManager, ofBuyer] = [id(8), id(9)];
  const phones = [newPhone(), newPhone()] as const;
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
      addRows(container, 'rms.users', [
        { id: owner, name: 'Вера Прежняя', position: 'владелец' },
        { id: manager, name: 'Анна Прежняя', position: 'управляющий' },
        { id: buyer, name: 'Игорь Прежний', position: 'закупщик' },
      ]);
      addRows(container, 'rms.user_access', [
        { user_id: owner, phone: null, is_owner: true },
        { user_id: manager, phone: phones[0], is_owner: false },
        { user_id: buyer, phone: phones[1], is_owner: false },
      ]);
      addRows(container, 'rms.user_roles', [
        { id: ofManager, user_id: manager, role: 'manager', whole_group: false },
        { id: ofBuyer, user_id: buyer, role: 'buyer', whole_group: false },
      ]);
      addRows(container, 'rms.user_role_venues', [{ role_id: ofManager, venue_id: venue }]);
      addRows(container, 'rms.user_role_cities', [{ role_id: ofBuyer, city_id: city }]);
    },
  });
  const system = await launch({ project, ports, environment: QUIET });
  await system.waitUntilReady();
  const access = new Access(system);
  const invited = await system.runCommand('owner:invite', 'Вера Прежняя', newPhone());
  expect(invited.exitCode, invited.output).toBe(0);
  const vera = tokenOfReply(await access.accept(linkIn(invited.output).token, PASSWORD));
  const places = { venues: [{ id: venue, name: 'Кафе у дома' }] };
  const cities = { cities: [{ id: city, name: 'Старгород' }] };
  expect(await rolesInList(access, vera, { id: manager })).toEqual([shownRole('manager', places)]);
  expect(await rolesInList(access, vera, { id: buyer })).toEqual([shownRole('buyer', cities)]);
  const anna = tokenOfReply(await access.accept((await access.invite(manager, vera)).token, PASSWORD));
  const shown = await accessOfRoles(access, anna);
  expect(shown?.roles).toEqual([shownRole('manager', places)]);
  expect(shown && levelsAt(shown, venue)).toEqual(highestOf(['manager']));
  expect((await access.journal(vera)).filter(({ action }) => action === 'role_changed')).toEqual([]);

  const first = forVenues('manager', { id: venue });
  await changeRoles(access, { id: manager, name: 'Анна Прежняя', position: 'управляющий', phone: phones[0] }, [first, forCities('buyer', { id: city })], [first]);
  expect((await accessOfRoles(access, anna))?.roles).toEqual([shownRole('buyer', cities), shownRole('manager', places)]);
});

/** The group С, and the one with two roles in it. */
async function groupC(launch: (options: { environment: Record<string, string> }) => Promise<DevSystem>) {
  const system = await launch({ environment: QUIET });
  await system.waitUntilReady();
  const run = async (...args: string[]) => {
    const { exitCode, output } = await system.runCommand('group:create', 'C', ...args);
    expect(exitCode, output).toBe(0);
  };
  await run();
  const access = new Access(system);
  const nina = (await access.users()).find(({ name }) => name === SEVERAL_ROLES_OF_GROUP_C);
  const idOf = (table: 'venues' | 'cities', name: string) => ({ id: query(access.container, `select id from rms.${table} where name = '${name}'`), name });
  return { system, access, nina, venue: idOf('venues', 'Самовар на Вокзальной'), city: idOf('cities', 'Лесногорье'), complete: () => run('--if-missing') };
}

test('the group С has Нина Ершова, who manages one cafe and buys for the whole city', async ({ launch }) => {
  allowStarts(1);
  const { access, nina, venue, city } = await groupC(launch);
  expect(nina).toMatchObject({ name: 'Нина Ершова', position: 'управляющий и закупщик', phone: '+70000000207' });
  expect(String(nina?.['id']).slice(-6)).toBe('010507');
  expect(await rolesInList(access, await access.owner(), { id: String(nina?.['id']) })).toEqual([shownRole('buyer', { cities: [city] }), shownRole('manager', { venues: [venue] })]);
  const token = await signedInAs(access, '+70000000207', TRAINING_PASSWORD);
  const shown = await accessOfRoles(access, token);
  expect(shown && levelsAt(shown, venue.id)).toEqual(highestOf(['manager', 'buyer']));
  const other = query(access.container, `select id from rms.venues where name = 'Кофе у окна на Лесной'`);
  expect(shown && levelsAt(shown, other)).toEqual(highestOf(['buyer']));
});

test('a group from before is completed with her by `--if-missing`, and a role that the owner has taken is not given back', async ({ launch }) => {
  allowStarts(1);
  const { access, nina, venue, city, complete } = await groupC(launch);
  const userId = String(nina?.['id']);
  // As a group of the version before: she has never been there.
  const own = `select id from rms.user_roles where user_id = '${userId}'`;
  for (const table of ['rms.user_role_cities', 'rms.user_role_venues']) query(access.container, `delete from ${table} where role_id in (${own})`);
  for (const table of ['rms.user_roles', 'rms.user_passwords', 'rms.user_access', 'rms.user_sessions', 'rms.user_invitations']) query(access.container, `delete from ${table} where user_id = '${userId}'`);
  query(access.container, `delete from rms.users where id = '${userId}'`);
  await complete();
  const owner = await access.owner();
  const manager = shownRole('manager', { venues: [venue] });
  const both = [shownRole('buyer', { cities: [city] }), manager];
  expect(await rolesInList(access, owner, { id: userId })).toEqual(both);

  const person = { id: userId, name: 'Нина Ершова', position: 'управляющий и закупщик', phone: '+70000000207' };
  const roles = [forCities('buyer', city), forVenues('manager', venue)];
  await changeRoles(access, person, [forVenues('manager', venue)], roles);
  await complete();
  expect(await rolesInList(access, owner, { id: userId })).toEqual([manager]);
  await changeRoles(access, person, [], [forVenues('manager', venue)]);
  await complete();
  expect(await rolesInList(access, owner, { id: userId })).toEqual([]);
});
