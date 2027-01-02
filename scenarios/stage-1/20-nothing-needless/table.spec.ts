import { Access } from '../../support/access.js';
import { mappingOf } from '../../support/json.js';
import { answerOf, EVERY_ROLE, forCities, forGroup, forVenues, type Level, NOT_ALLOWED, objectsIn, type RoleBody, type RoleName, ROLE_TITLES, SECTION_NAMES, shownRole } from '../../support/roles.js';
import { accessOfRoles, expectedLevels, highestOf, hireWithRoles, inTableOrder, levelsAt, placeOf, rolesInList, type RolesAccess } from '../../support/several-roles.js';
import { expect, test } from '../../support/several-roles-system.js';
import type { RoleSite } from '../../support/several-roles-world.js';
import { counted, countOf } from '../../support/stock-counts-api.js';
import { Founder } from '../../support/structure-system.js';

/** S44 and S53: several roles of one person. Every level is computed here from the table of the spec. */
test.describe.configure({ mode: 'default', timeout: 600_000 });

const GIVEN: readonly RoleName[] = EVERY_ROLE.filter((role) => role !== 'owner');
const PAIRS = GIVEN.flatMap((first, index) => GIVEN.slice(index + 1).map((second) => [first, second] as const));

/** Every venue where one of the roles works is listed with its levels, and no other venue. */
function expectVenues(shown: RolesAccess, roles: readonly RoleBody[], sites: readonly RoleSite[], what: string): void {
  const expected = sites.map((site) => ({ id: site.venue.id, cityId: site.city.id, levels: expectedLevels(roles, placeOf(site)) }));
  const byId = <T extends { readonly id: string }>(all: readonly T[]) => all.toSorted((one, other) => one.id.localeCompare(other.id));
  expect.soft(byId(shown.venues), what).toEqual(byId(expected));
}

test('two roles in two venues of one city: in each venue the levels of the role that works there, never of the other', async ({ stock, sites }) => {
  const access = new Access(stock.system);
  const { x, y } = sites;
  const owner = await access.owner();
  for (const [first, second] of PAIRS) {
    const roles = [forVenues(first, x.venue), forVenues(second, y.venue)];
    // Sent the other way round: the session lists them in the order of the table.
    const person = await hireWithRoles(access, roles.toReversed());
    const shown = await accessOfRoles(access, person.token);
    const what = `${ROLE_TITLES[first]} и ${ROLE_TITLES[second]}`;
    if (!shown) throw new Error(`${what}: no access`);
    expect.soft(shown.roles, what).toEqual([shownRole(first, { venues: [x.venue] }), shownRole(second, { venues: [y.venue] })]);
    expect.soft(shown.everywhere, `${what}: nothing is common to both`).toEqual(expectedLevels(roles, null));
    expectVenues(shown, roles, [x, y], what);
    expect.soft((await rolesInList(access, owner, person))?.map(({ role }) => role).toSorted(), what).toEqual([first, second].toSorted());
  }
});

test('two roles in one venue: every section has the higher of the two, and Борис sees the stock and decides the sale prices', async ({ stock, sites }) => {
  const access = new Access(stock.system);
  const { x } = sites;
  for (const [first, second] of PAIRS) {
    const roles = [forVenues(first, x.venue), forVenues(second, x.venue)];
    const person = await hireWithRoles(access, roles);
    const shown = await accessOfRoles(access, person.token);
    const what = `${ROLE_TITLES[first]} и ${ROLE_TITLES[second]}`;
    if (!shown) throw new Error(`${what}: no access`);
    expect.soft(shown.roles.map(({ role }) => role), what).toEqual(inTableOrder([first, second]));
    expect.soft(levelsAt(shown, x.venue.id), what).toEqual(highestOf([first, second]));
    expectVenues(shown, roles, [x], what);
  }
  const boris = await hireWithRoles(access, [forVenues('assistant_manager', x.venue), forVenues('brand_manager', x.venue)]);
  const shown = await accessOfRoles(access, boris.token);
  const levels: Readonly<Record<string, Level>> = shown ? levelsAt(shown, x.venue.id) : {};
  expect(levels['sale_prices']).toBe('decides');
  expect(levels['stock']).toBe('proposes');
  expect((await access.call('GET', `/api/warehouses/${x.warehouse.id}/stock`, { token: boris.token })).status).toBe(200);
  const count = countOf(x.warehouse, [counted(x.spare, '5')]);
  expect(answerOf(await access.call('POST', '/api/stock-counts', { token: boris.token, body: count }))).toEqual(NOT_ALLOWED);
  expect(access.count('rms.documents', `id = '${count.id}'`)).toBe(0);
});

test('roles of the group, of a city and of a venue together, and a city where nothing has opened is no refusal', async ({ stock, sites }) => {
  const access = new Access(stock.system);
  const { x, y, z } = sites;
  const roles = [forGroup('brand_manager'), forCities('buyer', z.city), forVenues('manager', x.venue)];
  const person = await hireWithRoles(access, roles);
  const shown = await accessOfRoles(access, person.token);
  if (!shown) throw new Error('No access');
  expect(shown.roles).toEqual([shownRole('brand_manager', 'group'), shownRole('buyer', { cities: [z.city] }), shownRole('manager', { venues: [x.venue] })]);
  expect(shown.everywhere).toEqual(highestOf(['brand_manager']));
  for (const site of [x, y, z]) expect.soft(levelsAt(shown, site.venue.id), site.venue.name).toEqual(expectedLevels(roles, placeOf(site)));
  expect(shown.venues.map(({ id }) => id)).toEqual(expect.arrayContaining([x.venue.id, z.venue.id]));

  const whole = await accessOfRoles(access, (await hireWithRoles(access, [forGroup('chef'), forGroup('accountant')])).token);
  expect(whole?.venues).toEqual([]);
  expect(whole?.everywhere).toEqual(highestOf(['chef', 'accountant']));
  const owner = await accessOfRoles(access, await access.owner());
  expect(owner?.roles).toEqual([shownRole('owner', 'group')]);
  expect(owner?.everywhere).toEqual(highestOf(['owner']));
  expect(Object.keys(owner?.everywhere ?? {}).toSorted()).toEqual([...SECTION_NAMES].toSorted());
  expect(owner?.venues).toEqual([]);

  const city = await new Founder(stock).city();
  const waiting = await hireWithRoles(access, [forCities('manager', city)]);
  for (const [path, list] of [['/api/shifts', 'shifts'], ['/api/warehouses', 'warehouses'], ['/api/morning', 'venues']] as const) {
    const reply = await access.call('GET', path, { token: waiting.token });
    expect.soft(reply.status, `${path}: ${reply.text}`).toBe(200);
    expect.soft(objectsIn(reply.body, list), path).toEqual([]);
  }
});

test('every warehouse of the list tells its venue and the three levels there, and one without any is not listed', async ({ stock, sites }) => {
  const access = new Access(stock.system);
  const { x, y, z } = sites;
  const founder = new Founder(stock);
  const central = await founder.warehouseBody(null);
  await founder.add('warehouse', central);
  const roles = [forGroup('accountant'), forVenues('manager', x.venue), forVenues('buyer', y.venue)];
  const person = await hireWithRoles(access, roles);
  const reply = await access.call('GET', '/api/warehouses', { token: person.token });
  const listed = new Map(objectsIn(reply.body, 'warehouses').map((warehouse) => [warehouse['id'], mappingOf(warehouse)]));
  const levelsOf = (place: RoleSite | null) => {
    const { stock: ofStock, goods_receipts, purchase_orders } = expectedLevels(roles, place && placeOf(place));
    return { stock: ofStock, goods_receipts, purchase_orders };
  };
  for (const site of [x, y, z]) {
    for (const { id } of [site.warehouse, site.office]) expect.soft(listed.get(id), site.venue.name).toMatchObject({ venueId: site.venue.id, levels: levelsOf(site) });
  }
  expect(listed.get(central.id)).toMatchObject({ venueId: null, levels: levelsOf(null) });

  const buyer = await hireWithRoles(access, [forVenues('buyer', x.venue), forVenues('chef', y.venue)]);
  const own = objectsIn((await access.call('GET', '/api/warehouses', { token: buyer.token })).body, 'warehouses').map(({ id }) => id);
  expect(new Set(own)).toEqual(new Set([x.warehouse.id, x.office.id, y.warehouse.id, y.office.id]));
});
