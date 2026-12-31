import { query } from '../../support/database.js';
import { said } from '../../support/stock-counts-system.js';
import { newId, ownName, spellingsOf, type Kind } from '../../support/structure-api.js';
import { expect, type Founder, test } from '../../support/structure-system.js';

/** No second city, brand, legal entity, venue or warehouse of the same name, however it is written. */
test.describe.configure({ mode: 'default', timeout: 90_000 });

const ROUNDS = 5;
const taken = (field: 'name' | 'warehouse.name') => ({ status: 409, body: { error: 'name_taken', field } });

const GROUP_LISTS = {
  city: (founder: Founder, name: string) => founder.cityBody(name),
  brand: (founder: Founder, name: string) => founder.brandBody(name),
  legal_entity: (founder: Founder, name: string) => founder.legalEntityBody(name),
} as const;
const TABLES = { city: 'rms.cities', brand: 'rms.brands', legal_entity: 'rms.legal_entities' } as const;

for (const kind of ['city', 'brand', 'legal_entity'] as const) {
  test(`a second ${kind} of the same name is refused in every spelling, one of another name is not`, async ({ founder }) => {
    const name = `${ownName('Орёл')} на Дону`;
    await founder.add(kind, GROUP_LISTS[kind](founder, name));
    const user = await founder.user();
    await founder.expectNoTrace(async () => {
      for (const spelling of [name, ...spellingsOf(name)]) {
        expect(said(await founder.api.post(kind, GROUP_LISTS[kind](founder, spelling), user)), JSON.stringify(spelling)).toEqual(taken('name'));
      }
    });
    await founder.add(kind, GROUP_LISTS[kind](founder, `${name} 2`));
    await founder.add(kind, GROUP_LISTS[kind](founder, name.replace(' на ', ' на-')));
  });
}

test('a venue and a warehouse get no name that another one has', async ({ founder }) => {
  const first = await founder.venue();
  const [user, again] = [await founder.user(), await founder.venueBody()];
  const [spelled = ''] = spellingsOf(first.name).slice(-1);
  await founder.expectNoTrace(async () => {
    expect(said(await founder.api.post('venue', { ...again, name: spelled }, user))).toEqual(taken('name'));
    const warehouse = { ...again.warehouse, name: ` ${first.warehouse.name.toUpperCase()} ` };
    expect(said(await founder.api.post('venue', { ...again, warehouse }, user))).toEqual(taken('warehouse.name'));
    const bar = await founder.warehouseBody(null, { legalEntityId: first.warehouse.legalEntityId });
    expect(said(await founder.api.post('warehouse', { ...bar, name: first.warehouse.name.toLowerCase() }, user))).toEqual(taken('name'));
  });
  // A warehouse may be called like a venue: these are different lists.
  await founder.add('warehouse', await founder.warehouseBody(first.id, { name: first.name }));
  await founder.add('venue', again);
});

test('a name is not corrected into one that is taken, but its own spelling can be corrected', async ({ founder }) => {
  const user = await founder.user();
  const legalEntityId = (await founder.legalEntity()).id;
  const [one, two] = [ownName('Ежи'), ownName('Ужи')];
  const [city] = [await founder.city(one), await founder.city(two)];
  const brand = await founder.brand(one);
  await founder.brand(two);
  const entity = await founder.legalEntity(one);
  await founder.legalEntity(two);
  const [venue, other] = [await founder.venue({ name: one }), await founder.venue({ name: two })];
  const warehouse = await founder.add('warehouse', await founder.warehouseBody(null, { name: one, legalEntityId }));
  await founder.add('warehouse', await founder.warehouseBody(null, { name: two, legalEntityId }));
  const corrections: readonly (readonly [Kind, string, (name: string) => object])[] = [
    ['city', city.id, (name) => ({ name, seen: { name: one } })],
    ['brand', brand.id, (name) => ({ name, umbrellaBrandId: null, seen: { name: one, umbrellaBrandId: null } })],
    ['legal_entity', entity.id, (name) => ({ name, seen: { name: one } })],
    ['venue', venue.id, (name) => ({ name, address: venue.address, cityId: venue.cityId, seen: { name: one, address: venue.address, cityId: venue.cityId } })],
    ['warehouse', warehouse.id, (name) => ({ name, seen: { name: one } })],
  ];
  await founder.expectNoTrace(async () => {
    for (const [kind, id, body] of corrections) expect(said(await founder.api.put(kind, id, body(` ${two.toUpperCase()} `), user)), kind).toEqual(taken('name'));
  });
  expect(other.name).toBe(two);
  for (const [kind, id, body] of corrections) expect(said(await founder.api.put(kind, id, body(one.toUpperCase()), user)), `${kind}: only the case`).toEqual({ status: 200, body: { id } });
});

test('two people add the same city or venue at the same moment: one of them has added it', async ({ founder }) => {
  const [olga, anna] = [await founder.user(), await founder.user('Анна Волкова')];
  for (let round = 1; round <= ROUNDS; round += 1) {
    const name = ownName('Двое');
    const cities = await Promise.all([founder.api.post('city', founder.cityBody(name), olga), founder.api.post('city', founder.cityBody(` ${name.toUpperCase()}`), anna)]);
    expect(cities.map(({ status }) => status).toSorted((one, other) => one - other), `round ${round}`).toEqual([201, 409]);
    const bodies = [await founder.venueBody(), await founder.venueBody()].map((body) => ({ ...body, name }));
    const venues = await Promise.all([founder.api.post('venue', bodies[0], olga), founder.api.post('venue', bodies[1], anna)]);
    expect(venues.map(({ status }) => status).toSorted((one, other) => one - other), `round ${round}`).toEqual([201, 409]);
    const structure = await founder.api.structure();
    expect(structure.cities.filter((city) => city.name.toLowerCase() === name.toLowerCase())).toHaveLength(1);
    expect(structure.venues.filter((venue) => venue.name === name)).toHaveLength(1);
  }
});

test('the database itself keeps cities, brands and legal entities apart, venues and warehouses of old it leaves alone', async ({ founder, stock }) => {
  const name = `${ownName('Индекс')} и Ко`;
  for (const [kind, table] of Object.entries(TABLES)) {
    await founder.add(kind as keyof typeof TABLES, GROUP_LISTS[kind as keyof typeof TABLES](founder, name));
    // Spaces are cut before anything is written, so only what stays is asked of the index.
    for (const spelling of [name, name.toUpperCase(), name.toLowerCase(), name.replaceAll('ё', 'е')]) {
      const insert = `begin; insert into ${table} (id, name) values ('${newId()}', '${spelling}'); rollback`;
      expect(() => query(stock.container, insert), `${table}: ${JSON.stringify(spelling)}`).toThrow(/duplicate key|unique/i);
    }
  }
  const venue = await founder.venue();
  for (const [table, id] of [['rms.venues', venue.id], ['rms.warehouses', venue.warehouse.id]]) {
    const columns = query(stock.container, `select string_agg(column_name, ', ') from information_schema.columns where table_schema || '.' || table_name = '${table}' and column_name <> 'id'`);
    expect(query(stock.container, `begin; insert into ${table} (id, ${columns}) select '${newId()}', ${columns} from ${table} where id = '${id}' returning 1; rollback`), table).toBe('1');
  }
});
