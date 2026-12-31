import { isSameName } from '@rms/domain';
import { expect, test } from 'vitest';

import { groupC } from './group-c.ts';
import { findMissingPart } from './group-content.ts';
import { groupM } from './group-m.ts';

const { cities = [], legalEntities, brands, venues, venueBrands, warehouses, users, pointsOfSale = [] } = groupC;

test('six venues, four of them in the first city and one in each of the others', () => {
  expect(cities.map(({ name }) => venues.filter(({ city }) => city === name).length)).toEqual([4, 1, 1]);
  expect(venues).toHaveLength(6);
});

test('three brands without an umbrella, each works somewhere, and one venue has two', () => {
  expect(brands).toHaveLength(3);
  expect(brands.filter(({ umbrellaBrandId }) => umbrellaBrandId)).toEqual([]);
  expect(new Set(venueBrands.map(({ brandId }) => brandId))).toEqual(new Set(brands.map(({ id }) => id)));
  const counts = venues.map(({ id }) => venueBrands.filter(({ venueId }) => venueId === id).length);
  expect(counts.toSorted((one, other) => one - other)).toEqual([1, 1, 1, 1, 1, 2]);
});

test('seven warehouses: a kitchen and a bar of different owners in one venue of the first city, one in every other', () => {
  expect(warehouses).toHaveLength(7);
  const [shared, ...more] = venues.filter(({ id }) => warehouses.filter(({ venueId }) => venueId === id).length === 2);
  expect(more).toEqual([]);
  expect(shared?.city).toBe(cities[0]?.name);
  const owners = warehouses.filter(({ venueId }) => venueId === shared?.id).map(({ legalEntityId }) => legalEntityId);
  expect(new Set(owners)).toEqual(new Set(legalEntities.map(({ id }) => id)));
});

test('the till belongs to the first venue', () => {
  const [point] = pointsOfSale;
  expect(warehouses.find(({ id }) => id === point?.warehouseId)?.venueId).toBe(venues[0]?.id);
});

test('an owner, two managers and an assistant', () => {
  expect(users.map(({ position }) => position.split(',')[0])).toEqual(['владелец', 'управляющий', 'управляющий', 'помощник управляющего']);
});

test('the structure and the people have ids of their own, the goods are those of group M', () => {
  const idsOf = (group: typeof groupC) => [group.cities ?? [], group.legalEntities, group.brands, group.venues, group.warehouses, group.users].flat().map(({ id }) => id);
  expect(idsOf(groupC).filter((id) => idsOf(groupM).includes(id))).toEqual([]);
  expect(groupC.stockItems).toEqual(groupM.stockItems);
  expect(groupC.dishPrices).toEqual(groupM.dishPrices);
});

test('no two parts of a kind have one name', () => {
  for (const rows of [cities, legalEntities, brands, venues, warehouses]) {
    expect(rows.filter(({ name }, index) => rows.some((other, place) => place < index && isSameName(other.name, name)))).toEqual([]);
  }
});

test('neither group completes the other one', () => {
  expect(findMissingPart(groupC, groupM)).toBeUndefined();
  expect(findMissingPart(groupM, groupC)).toBeUndefined();
});

test('a group M whose city got its id from the migration is completed', () => {
  const migrated = { ...groupM, cities: [{ id: 'made-by-the-migration', name: 'Приозёрск' }], suppliers: [], brands: groupM.brands.map((brand) => ({ umbrellaBrandId: null, ...brand })), venueBrands: groupM.venueBrands.map((link) => ({ ...link, endsOn: null })) };
  expect(findMissingPart(migrated, groupM)).toEqual({ users: [], stockItems: [], suppliers: groupM.suppliers });
  expect(findMissingPart({ ...migrated, cities: [...migrated.cities, { id: 'own', name: 'Свой город' }] }, groupM)).toBeUndefined();
});
