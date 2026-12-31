import { randomUUID } from 'node:crypto';

import { query } from '../../support/database.js';
import { NOT_FOUND, refusal, said, USER_UNKNOWN, WRONG } from '../../support/stock-counts-system.js';
import { newId, ownName, type Kind } from '../../support/structure-api.js';
import { expect, type Founder, test } from '../../support/structure-system.js';

/** Every refusal next to the nearest legal case. After a refusal nothing is changed. */
test.describe.configure({ mode: 'default', timeout: 90_000 });

const UMBRELLA_HAS_UMBRELLA = refusal(409, 'umbrella_has_umbrella');
const long = (length: number) => `${ownName('Д')} `.padEnd(length, 'ж');

async function refused(founder: Founder, expected: object, cases: readonly (readonly [string, Kind, unknown])[]): Promise<void> {
  const user = await founder.user();
  await founder.expectNoTrace(async () => {
    for (const [what, kind, body] of cases) expect.soft(said(await founder.api.post(kind, body, user)), what).toEqual(expected);
  });
}

test('a name of 1 to 100 characters after cutting the spaces, without control characters', async ({ founder }) => {
  const venue = await founder.venueBody();
  const names = ['', '   ', long(101), `Два\nряда ${randomUUID()}`, `Таб\t${randomUUID()}`, `Ноль\u0000${randomUUID()}`];
  await refused(founder, WRONG, [
    ...names.flatMap((name) => [
      [`city ${JSON.stringify(name)}`, 'city', founder.cityBody(name)],
      [`brand ${JSON.stringify(name)}`, 'brand', founder.brandBody(name)],
      [`legal entity ${JSON.stringify(name)}`, 'legal_entity', founder.legalEntityBody(name)],
      [`venue ${JSON.stringify(name)}`, 'venue', { ...venue, name }],
      [`its warehouse ${JSON.stringify(name)}`, 'venue', { ...venue, warehouse: { ...venue.warehouse, name } }],
      [`warehouse ${JSON.stringify(name)}`, 'warehouse', { id: newId(), name, venueId: null, legalEntityId: venue.warehouse.legalEntityId }],
    ] as const),
    ['no name', 'city', { id: newId() }],
    ['no id', 'city', { name: ownName('Город') }],
  ]);
  await founder.add('city', founder.cityBody(`  ${long(100)}  `));
  await founder.add('city', founder.cityBody('Щ'));
  await founder.add('venue', { ...venue, name: long(100) });
});

test('a venue has an address of 1 to 200 characters and from 1 to 10 brands, each once, and its warehouse', async ({ founder }) => {
  const venue = await founder.venueBody();
  const brands: string[] = [];
  for (let index = 0; index < 11; index += 1) brands.push((await founder.brand()).id);
  const { warehouse: _warehouse, ...alone } = venue;
  await refused(founder, WRONG, [
    ['empty address', 'venue', { ...venue, address: '  ' }],
    ['address of 201', 'venue', { ...venue, address: 'у'.repeat(201) }],
    ['two lines', 'venue', { ...venue, address: 'ул. Мира,\n1' }],
    ['no brand', 'venue', { ...venue, brandIds: [] }],
    ['11 brands', 'venue', { ...venue, brandIds: brands }],
    ['one brand twice', 'venue', { ...venue, brandIds: [brands[0], brands[0]] }],
    ['no warehouse', 'venue', alone],
  ]);
  await founder.add('venue', { ...venue, address: 'у'.repeat(200), brandIds: brands.slice(0, 10) });
});

test('without a known person nothing is added and nothing corrected', async ({ founder }) => {
  const city = await founder.city();
  const venue = await founder.venueBody();
  await founder.expectNoTrace(async () => {
    for (const user of [undefined, { id: randomUUID() }]) {
      for (const [kind, body] of [['city', founder.cityBody()], ['brand', founder.brandBody()], ['legal_entity', founder.legalEntityBody()], ['venue', venue], ['warehouse', { id: newId(), name: ownName('Бар'), venueId: null, legalEntityId: venue.warehouse.legalEntityId }]] as const) {
        expect(said(await founder.api.post(kind, body, user)), kind).toEqual(USER_UNKNOWN);
      }
      expect(said(await founder.api.put('city', city.id, { name: ownName('Иное'), seen: { name: city.name } }, user))).toEqual(USER_UNKNOWN);
    }
  });
});

test('an unknown city, brand, venue or legal entity is not found, nor is an unknown thing to correct', async ({ founder }) => {
  const venue = await founder.venueBody();
  const unknown = newId();
  const legalEntityId = venue.warehouse.legalEntityId;
  await refused(founder, NOT_FOUND, [
    ['umbrella', 'brand', founder.brandBody(ownName('Бренд'), unknown)],
    ['city of a venue', 'venue', { ...venue, cityId: unknown }],
    ['brand of a venue', 'venue', { ...venue, brandIds: [...venue.brandIds, unknown] }],
    ['legal entity of a venue', 'venue', { ...venue, warehouse: { ...venue.warehouse, legalEntityId: unknown } }],
    ['venue of a warehouse', 'warehouse', { id: newId(), name: ownName('Бар'), venueId: unknown, legalEntityId }],
    ['legal entity of a warehouse', 'warehouse', { id: newId(), name: ownName('Бар'), venueId: null, legalEntityId: unknown }],
  ]);
  await founder.add('venue', venue);
  const user = await founder.user();
  const name = ownName('Нет');
  const nobody = { name, seen: { name } };
  await founder.expectNoTrace(async () => {
    for (const [kind, body] of [['city', nobody], ['legal_entity', nobody], ['warehouse', nobody], ['brand', { name, umbrellaBrandId: null, seen: { name, umbrellaBrandId: null } }], ['venue', { name, address: 'a', cityId: venue.cityId, seen: { name, address: 'a', cityId: venue.cityId } }]] as const) {
      expect(said(await founder.api.put(kind, unknown, body, user)), kind).toEqual(NOT_FOUND);
    }
    const seen = { name: venue.name, address: venue.address, cityId: venue.cityId };
    expect(said(await founder.api.put('venue', venue.id, { ...seen, cityId: unknown, seen }, user)), 'moved to an unknown city').toEqual(NOT_FOUND);
  });
});

test('an umbrella brand has no umbrella of its own, and a brand that others belong to gets none', async ({ founder }) => {
  const umbrella = await founder.brand();
  const member = await founder.brand(ownName('Член'), umbrella.id);
  const free = await founder.brand();
  await refused(founder, UMBRELLA_HAS_UMBRELLA, [['under a member', 'brand', founder.brandBody(ownName('Внук'), member.id)]]);
  const user = await founder.user();
  const into = (brand: { id: string; name: string }, umbrellaBrandId: string) => founder.api.put('brand', brand.id, { name: brand.name, umbrellaBrandId, seen: { name: brand.name, umbrellaBrandId: null } }, user);
  await founder.expectNoTrace(async () => {
    expect(said(await into(umbrella, free.id)), 'it has members').toEqual(UMBRELLA_HAS_UMBRELLA);
    expect(said(await into(free, member.id)), 'under a member').toEqual(UMBRELLA_HAS_UMBRELLA);
    expect((await into(free, free.id)).status, 'under itself').toBeGreaterThanOrEqual(400);
  });
  expect((await into(free, umbrella.id)).status).toBe(200);
});

test('venue and warehouse are added together or not at all', async ({ founder, stock }) => {
  const taken = await founder.venue();
  const [body, user] = [await founder.venueBody(), await founder.user()];
  const none = async () => {
    expect(query(stock.container, `select (select count(*) from rms.venues where id = '${body.id}') + (select count(*) from rms.venue_brands where venue_id = '${body.id}') + (select count(*) from rms.warehouses where id = '${body.warehouse.id}')`)).toBe('0');
    expect(await founder.api.entries(body.name)).toEqual([]);
  };
  const answer = await founder.api.post('venue', { ...body, warehouse: { ...body.warehouse, name: taken.warehouse.name } }, user);
  expect(said(answer)).toEqual({ status: 409, body: { error: 'name_taken', field: 'warehouse.name' } });
  await none();
  try {
    query(
      stock.container,
      `create schema scenario_structure; create function scenario_structure.refuse() returns trigger language plpgsql as
       $$ begin if new.id = '${body.warehouse.id}' then raise exception 'no warehouse today'; end if; return new; end $$;
       create trigger scenario_structure before insert on rms.warehouses for each row execute function scenario_structure.refuse()`,
    );
    expect((await founder.api.post('venue', body, user)).status).toBeGreaterThanOrEqual(500);
    await none();
  } finally {
    query(stock.container, 'drop schema if exists scenario_structure cascade');
  }
  await founder.add('venue', body, user);
});

test('a correction never moves a warehouse to another owner or place', async ({ founder, stock }) => {
  const venue = await founder.venue();
  const other = await founder.venue();
  const user = await founder.user();
  const owner = () => query(stock.container, `select venue_id, legal_entity_id from rms.warehouses where id = '${venue.warehouse.id}'`);
  const before = owner();
  const name = ownName('Кладовая');
  const answer = await founder.api.put('warehouse', venue.warehouse.id, { name, venueId: other.id, legalEntityId: other.warehouse.legalEntityId, seen: { name: venue.warehouse.name } }, user);
  expect([200, 400]).toContain(answer.status);
  expect(owner()).toBe(before);
});
