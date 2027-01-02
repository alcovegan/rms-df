import { PURCHASERS_OF_GROUP_C } from '../../support/access.js';
import { query, readRows, readTables } from '../../support/database.js';
import { connectTill } from '../../support/exchange.js';
import { allowStarts } from '../../support/fixtures.js';
import { MorningApi } from '../../support/morning-api.js';
import { DEFAULT_POINT_OF_SALE } from '../../support/sales-system.js';
import { StockApi } from '../../support/stock-api.js';
import { expect, StockSystem, test } from '../../support/stock-system.js';
import { Founder } from '../../support/structure-system.js';
import { newId, StructureApi } from '../../support/structure-api.js';
import type { DevSystem } from '../../support/system.js';

/** The training group С of the ticket: six venues in three cities. Its names are invented, so only its shape is checked. */
test.describe.configure({ mode: 'default', timeout: 120_000 });

const QUIET = { environment: { TRAINING_TILL_SHIFTS: 'none' } };
const CYRILLIC = 'С';

async function started(launch: (options: typeof QUIET) => Promise<DevSystem>): Promise<DevSystem> {
  const system = await launch(QUIET);
  await system.waitUntilReady();
  return system;
}

/** What both groups have in common, by names: the ids of the structure differ. */
function goodsOf(container: string): string[] {
  const rows = (sql: string) => query(container, sql);
  return [
    rows('select name, unit, kind from rms.stock_items order by 1, 2, 3'),
    rows('select name from rms.dishes order by 1'),
    rows('select d.name, p.price, p.valid_from from rms.dish_prices p join rms.dishes d on d.id = p.dish_id order by 1, 3'),
    rows('select name from rms.suppliers order by 1'),
    rows('select s.name, i.name, p.price, p.valid_from from rms.agreed_prices p join rms.suppliers s on s.id = p.supplier_id join rms.stock_items i on i.id = p.stock_item_id order by 1, 2, 4'),
    rows('select i.name, r.quantity from rms.recipe_ingredients r join rms.stock_items i on i.id = r.stock_item_id order by 1, 2'),
  ];
}

test('`group:create C` brings 6 venues, 3 cities, 3 brands, 2 legal entities, 7 warehouses and 4 people', async ({ checkout, launch }) => {
  allowStarts(1);
  const system = await started(launch);
  const { exitCode, output } = await system.runCommand('group:create', 'C');
  expect(exitCode, output).toBe(0);
  const { cities, brands, legalEntities, venues, warehouses } = await new StructureApi(system.ports.server).structure();
  expect([cities.length, brands.length, legalEntities.length, venues.length, warehouses.length]).toEqual([3, 3, 2, 6, 7]);
  expect(cities.map((city) => venues.filter(({ cityId }) => cityId === city.id).length).toSorted((one, other) => one - other)).toEqual([1, 1, 4]);
  expect(brands.filter(({ umbrellaBrandId }) => umbrellaBrandId !== null)).toEqual([]);
  for (const brand of brands) expect(venues.some(({ brandIds }) => brandIds.includes(brand.id)), brand.name).toBe(true);
  expect(venues.map(({ brandIds }) => brandIds.length).toSorted((one, other) => one - other)).toEqual([1, 1, 1, 1, 1, 2]);
  const ofVenue = venues.map(({ id }) => warehouses.filter(({ venueId }) => venueId === id));
  expect(ofVenue.map((own) => own.length).toSorted((one, other) => one - other)).toEqual([1, 1, 1, 1, 1, 2]);
  const first = cities.find((city) => venues.filter(({ cityId }) => cityId === city.id).length === 4);
  const double = venues.find((_venue, index) => ofVenue[index]?.length === 2);
  expect(double?.cityId, 'kitchen and bar are in the first city').toBe(first?.id);
  expect(new Set(ofVenue.find((own) => own.length === 2)?.map(({ legalEntityId }) => legalEntityId)).size).toBe(2);
  const people = await new StockApi(system.ports.server).users();
  // Ticket 19 adds two more people to this group, and nobody else may appear.
  const added = people.map(({ name }) => name).filter((name) => PURCHASERS_OF_GROUP_C.includes(name));
  expect([[], PURCHASERS_OF_GROUP_C]).toContainEqual(added.toSorted((one, other) => one.localeCompare(other, 'ru')));
  const positions = people
    .filter(({ name }) => !PURCHASERS_OF_GROUP_C.includes(name))
    .map(({ position }) => position.split(',')[0] ?? '')
    .toSorted((one, other) => one.localeCompare(other, 'ru'));
  expect(positions).toEqual(['владелец', 'помощник управляющего', 'управляющий', 'управляющий']);
  const till = query(system.databaseContainer, `select v.city_id from rms.points_of_sale p join rms.warehouses w on w.id = p.warehouse_id join rms.venues v on v.id = w.venue_id where p.id = '${DEFAULT_POINT_OF_SALE}'`);
  expect(till, 'the training till stands in the first city').toBe(first?.id);

  // The example of the ticket: the seventh venue, in the second or third city.
  const founder = new Founder(new StockSystem(system, connectTill(system.ports, checkout.directory), {}));
  const city = cities.find(({ id }) => id !== first?.id);
  const author = (await founder.stock.api.users()).find(({ position }) => position === 'владелец');
  const venue = await founder.venueBody({ cityId: city?.id ?? '', brandIds: [brands[0]?.id ?? ''], warehouse: { id: newId(), name: 'Склад седьмого', legalEntityId: legalEntities[0]?.id ?? '' }, name: 'Седьмое кафе' });
  await founder.add('venue', venue, author);
  const shown = (await new MorningApi(founder.stock.api).morning()).venues;
  expect(shown).toHaveLength(7);
  expect(shown.find(({ id }) => id === venue.id)).toMatchObject({ city: city?.name, hasTill: false });
});

test('the Cyrillic letter creates the same group, with the same ids, and the same goods, recipes and prices as М', async ({ launch, stock }) => {
  allowStarts(3);
  const [latin, cyrillic] = [await started(launch), await started(launch)];
  for (const [system, letter] of [[latin, 'C'], [cyrillic, CYRILLIC]] as const) {
    const { exitCode, output } = await system.runCommand('group:create', letter);
    expect(exitCode, output).toBe(0);
  }
  for (const table of ['rms.cities', 'rms.brands', 'rms.legal_entities', 'rms.venues', 'rms.warehouses', 'rms.users']) {
    expect(readRows(cyrillic.databaseContainer, table).map(({ id }) => String(id)).toSorted((one, other) => one.localeCompare(other)), table).toEqual(readRows(latin.databaseContainer, table).map(({ id }) => String(id)).toSorted((one, other) => one.localeCompare(other)));
  }
  const m = await launch(QUIET);
  await m.waitUntilReady();
  expect((await m.runCommand('group:create', 'M')).exitCode).toBe(0);
  expect(goodsOf(latin.databaseContainer)).toEqual(goodsOf(m.databaseContainer));
  const ids = async (system: DevSystem): Promise<string[]> => {
    const { cities, brands, legalEntities, venues, warehouses } = await new StructureApi(system.ports.server).structure();
    return [cities, brands, legalEntities, venues, warehouses].flatMap((all: readonly { readonly id: string }[]) => all.map(({ id }) => id));
  };
  const ofM = new Set([...(await ids(m)), ...(await stock.api.users()).map(({ id }) => id)]);
  expect((await ids(latin)).filter((id) => ofM.has(id)), 'ids of its own').toEqual([]);
  expect(readRows(latin.databaseContainer, 'rms.users').filter(({ id }) => ofM.has(String(id)))).toEqual([]);
});

test('С is created once, `--if-missing` leaves it alone, and it is not mixed with М', async ({ launch }) => {
  allowStarts(2);
  const system = await started(launch);
  const created = await system.runCommand('group:create', 'C');
  expect(created.exitCode, created.output).toBe(0);
  expect(created.output, 'what was created').toMatch(/(?<!\d)7(?!\d)|склад|warehouse/i);
  const tables = () => Object.entries(readTables(system.databaseContainer)).filter(([name]) => !name.endsWith('.till_exchange'));
  const before = tables();
  expect((await system.runCommand('group:create', 'C')).exitCode).not.toBe(0);
  const again = await system.runCommand('group:create', 'C', '--if-missing');
  expect(again.exitCode, again.output).toBe(0);
  expect((await system.runCommand('group:create', 'M')).exitCode).not.toBe(0);
  expect(tables()).toEqual(before);
  const other = await started(launch);
  expect((await other.runCommand('group:create', 'M')).exitCode).toBe(0);
  const ofM = () => Object.entries(readTables(other.databaseContainer)).filter(([name]) => !name.endsWith('.till_exchange'));
  const m = ofM();
  expect((await other.runCommand('group:create', 'C')).exitCode).not.toBe(0);
  expect(ofM()).toEqual(m);
});
