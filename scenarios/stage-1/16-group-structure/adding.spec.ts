import { documentLine, documentOf } from '../../support/stock-api.js';
import { newId, ownName } from '../../support/structure-api.js';
import { expect, test } from '../../support/structure-system.js';

/** The example of the ticket through the API: what is added is there at once, everywhere. */
test.describe.configure({ mode: 'default', timeout: 90_000 });

test('a venue with its city, brand and warehouse is in the structure as it was added', async ({ founder }) => {
  const [city, brand, legalEntity] = [await founder.city(), await founder.brand(), await founder.legalEntity()];
  const venue = await founder.venue({ cityId: city.id, brandIds: [brand.id], address: 'пр. Мира, 12', warehouse: { id: newId(), name: ownName('Склад'), legalEntityId: legalEntity.id } });
  const structure = await founder.api.structure();
  expect(structure.cities).toContainEqual({ id: city.id, name: city.name });
  expect(structure.brands).toContainEqual({ id: brand.id, name: brand.name, umbrellaBrandId: null });
  expect(structure.legalEntities).toContainEqual({ id: legalEntity.id, name: legalEntity.name });
  expect(structure.venues).toContainEqual({ id: venue.id, name: venue.name, cityId: city.id, address: 'пр. Мира, 12', brandIds: [brand.id] });
  expect(structure.warehouses).toContainEqual({ ...venue.warehouse, venueId: venue.id });
});

test('a new venue is on the morning screen at once, without a till, and its warehouse takes an opening balance', async ({ founder, stock, morning }) => {
  const city = await founder.city();
  const venue = await founder.venue({ cityId: city.id });
  const shown = (await morning.morning()).venues.find(({ id }) => id === venue.id);
  expect(shown).toMatchObject({ name: venue.name, city: city.name, hasTill: false });
  expect(await stock.api.warehouses()).toContainEqual(expect.objectContaining({ id: venue.warehouse.id, name: venue.warehouse.name }));
  const chicken = await stock.item();
  await stock.record('stocktake', documentOf(venue.warehouse, [documentLine(chicken, '4', '320')]));
  expect(await stock.api.stock(venue.warehouse)).toMatchObject([{ stockItemId: chicken.id, quantity: '4', cost: '1280' }]);
});

test('a venue has two brands, listed by name, and a brand may belong to an umbrella brand', async ({ founder }) => {
  const umbrella = await founder.brand(ownName('Зонт'));
  const later = await founder.brand(ownName('Яблоко'), umbrella.id);
  const earlier = await founder.brand(ownName('Арбуз'), umbrella.id);
  const venue = await founder.venue({ brandIds: [later.id, earlier.id] });
  const structure = await founder.api.structure();
  expect(structure.venues.find(({ id }) => id === venue.id)?.brandIds).toEqual([earlier.id, later.id]);
  for (const { id } of [earlier, later]) expect(structure.brands.find((brand) => brand.id === id)?.umbrellaBrandId).toBe(umbrella.id);
  const own = [earlier.id, umbrella.id, later.id];
  expect(structure.brands.map(({ id }) => id).filter((id) => own.includes(id)), 'by name').toEqual(own);
});

test('one venue has a kitchen and a bar of two legal entities, and the group a warehouse of its own: each keeps its own stock', async ({ founder, stock }) => {
  const venue = await founder.venue();
  const bar = await founder.add('warehouse', await founder.warehouseBody(venue.id));
  const common = await founder.add('warehouse', await founder.warehouseBody(null));
  const { warehouses } = await founder.api.structure();
  const ofVenue = warehouses.filter(({ venueId }) => venueId === venue.id);
  expect(ofVenue.map(({ id }) => id).toSorted()).toEqual([venue.warehouse.id, bar.id].toSorted());
  expect(new Set(ofVenue.map(({ legalEntityId }) => legalEntityId)).size).toBe(2);
  expect(warehouses).toContainEqual({ ...common, venueId: null });
  const chicken = await stock.item();
  await stock.record('stocktake', documentOf(bar, [documentLine(chicken, '1', '300')]));
  expect(await stock.api.stock(venue.warehouse)).toEqual([]);
  expect(await stock.api.stock(common)).toEqual([]);
  expect(await stock.api.stock(bar)).toMatchObject([{ quantity: '1' }]);
});

test('names and the address are kept as typed, without the spaces around and with one space between the words', async ({ founder }) => {
  const word = ownName('Ёлки');
  const city = founder.cityBody(`   ${word.replaceAll(' ', '   ')}  Палки `);
  await founder.add('city', city);
  const venue = await founder.venue({ name: `  ${word}   у   Реки `, address: '  ул. Речная, 5  ', cityId: city.id });
  const structure = await founder.api.structure();
  expect(structure.cities.find(({ id }) => id === city.id)?.name).toBe(`${word} Палки`);
  expect(structure.venues.find(({ id }) => id === venue.id)).toMatchObject({ name: `${word} у Реки`, address: 'ул. Речная, 5' });
});
