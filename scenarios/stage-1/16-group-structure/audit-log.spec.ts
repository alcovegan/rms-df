import { query, queryAs } from '../../support/database.js';
import { newId, ownName } from '../../support/structure-api.js';
import { expect, test } from '../../support/structure-system.js';

/** Who has added or corrected what. And what the server is allowed to do in the database. */
test.describe.configure({ mode: 'default', timeout: 90_000 });

const INSUFFICIENT_PRIVILEGE = /42501/;

test('the journal tells who has added what, with names and not ids, one entry per action', async ({ founder }) => {
  const olga = await founder.user();
  const city = await founder.city();
  const [umbrella, legalEntity] = [await founder.brand(), await founder.legalEntity()];
  const brand = await founder.brand(ownName('Член'), umbrella.id);
  const venue = await founder.venue({ cityId: city.id, brandIds: [brand.id], warehouse: { id: newId(), name: ownName('Склад'), legalEntityId: legalEntity.id } });
  const bar = await founder.add('warehouse', await founder.warehouseBody(venue.id, { legalEntityId: legalEntity.id }));
  const common = await founder.add('warehouse', await founder.warehouseBody(null, { legalEntityId: legalEntity.id }));
  const one = async (name: string, kind: string) => {
    const own = (await founder.api.entries(name)).filter(({ content }) => content['kind'] === kind && content['name'] === name);
    expect(own, `${kind} ${name}`).toHaveLength(1);
    expect(own[0]).toMatchObject({ action: 'structure_added', userName: olga.name });
    expect(own[0]?.entry).not.toHaveProperty('documentId');
    return own[0]?.content;
  };
  await one(city.name, 'city');
  await one(legalEntity.name, 'legal_entity');
  expect(await one(umbrella.name, 'brand')).toMatchObject({ umbrellaBrandName: null });
  expect(await one(brand.name, 'brand')).toMatchObject({ umbrellaBrandName: umbrella.name });
  expect(await one(venue.name, 'venue')).toMatchObject({ cityName: city.name, address: venue.address, brandNames: [brand.name], warehouseName: venue.warehouse.name });
  expect(await one(bar.name, 'warehouse')).toMatchObject({ venueName: venue.name, legalEntityName: legalEntity.name });
  expect(await one(common.name, 'warehouse')).toMatchObject({ venueName: null, legalEntityName: legalEntity.name });
});

test('a correction tells the name before and only what has become different', async ({ founder }) => {
  const user = await founder.user('Анна Волкова');
  const [city, next] = [await founder.city(), await founder.city()];
  const venue = await founder.venue({ cityId: city.id });
  const umbrella = await founder.brand();
  const brand = await founder.brand();
  const name = ownName('Переезд');
  const seen = { name: venue.name, address: venue.address, cityId: city.id };
  expect((await founder.api.put('venue', venue.id, { name, address: 'ул. Дальняя, 9', cityId: next.id, seen }, user)).status).toBe(200);
  const changed = async (wanted: string) => (await founder.api.entries(wanted)).filter(({ action }) => action === 'structure_changed');
  const [first, ...more] = await changed(name);
  expect(more).toEqual([]);
  expect(first?.userName).toBe(user.name);
  expect(first?.content).toMatchObject({ kind: 'venue', name: venue.name });
  expect(first?.content['changes']).toHaveLength(3);
  expect(first?.content['changes']).toEqual(expect.arrayContaining([{ field: 'name', from: venue.name, to: name }, { field: 'address', from: venue.address, to: 'ул. Дальняя, 9' }, { field: 'city', from: city.name, to: next.name }]));
  const body = { name: brand.name, umbrellaBrandId: umbrella.id, seen: { name: brand.name, umbrellaBrandId: null } };
  expect((await founder.api.put('brand', brand.id, body, user)).status).toBe(200);
  const [ofBrand] = await changed(brand.name);
  expect(ofBrand?.content).toMatchObject({ kind: 'brand', name: brand.name });
  expect(ofBrand?.content['changes']).toEqual([expect.objectContaining({ field: 'umbrellaBrand', to: umbrella.name })]);
});

test('PostgreSQL lets the server read and add, correct exactly what can be corrected, and never delete', async ({ founder, stock }) => {
  await founder.venue();
  const { container } = stock;
  const updatable = (table: string) =>
    query(container, `select coalesce(string_agg(attname, ' ' order by attname), '') from pg_attribute where attrelid = '${table}'::regclass and attnum > 0 and not attisdropped and has_column_privilege('rms_app', '${table}', attname, 'UPDATE')`);
  const expected = { 'rms.cities': 'name', 'rms.brands': 'name umbrella_brand_id', 'rms.legal_entities': 'name', 'rms.venues': 'address city_id name', 'rms.warehouses': 'name', 'rms.venue_brands': '' };
  for (const [table, columns] of Object.entries(expected)) {
    expect.soft(updatable(table), `${table}: what may be corrected`).toBe(columns);
    const granted = query(container, `select string_agg(name, ' ' order by name) from unnest(array['SELECT', 'INSERT', 'DELETE', 'TRUNCATE']) as name where has_table_privilege('rms_app', '${table}', name)`);
    expect.soft(granted, table).toBe('INSERT SELECT');
    expect.soft(() => queryAs('rms_app', container, `begin; delete from ${table}; rollback`), table).toThrow(INSUFFICIENT_PRIVILEGE);
  }
});
