import { expect, test } from 'vitest';

import { findMissingPart, isEmpty, type TrainingGroup } from './group-content.ts';
import { groupM } from './group-m.ts';

/** As the database returns it: other order, null for a column without a value. */
const STORED: TrainingGroup = {
  ...groupM,
  brands: groupM.brands.map((brand) => ({ umbrellaBrandId: null, ...brand })).toReversed(),
  venueBrands: groupM.venueBrands.map((link) => ({ ...link, endsOn: null })),
};
const OLD: TrainingGroup = { ...STORED, users: [], stockItems: [] };
const NOTHING: TrainingGroup = {
  legalEntities: [],
  brands: [],
  venues: [],
  venueBrands: [],
  warehouses: [],
  users: [],
  stockItems: [],
};

test('group M from before the stock gets its people and goods', () => {
  expect(findMissingPart(OLD, groupM)).toEqual({ users: groupM.users, stockItems: groupM.stockItems });
});

test('only what is missing is added', () => {
  const [anna, ...others] = groupM.users;
  if (!anna) throw new Error('Group M has people');

  expect(findMissingPart({ ...STORED, users: [anna] }, groupM)).toEqual({ users: others, stockItems: [] });
});

test('a whole group M gets nothing', () => {
  expect(findMissingPart(STORED, groupM)).toBeUndefined();
});

test.each<[string, Partial<TrainingGroup>]>([
  ['with one more warehouse', { warehouses: [...OLD.warehouses, { id: 'one-more', name: 'Ещё склад', legalEntityId: 'any' }] }],
  ['without one of its venues', { venues: OLD.venues.slice(1) }],
  ['with a warehouse of another venue', { warehouses: OLD.warehouses.map((warehouse) => ({ ...warehouse, venueId: null })) }],
  ['of somebody else', { legalEntities: [{ id: 'other', name: 'ООО «Другие»' }] }],
])('a structure %s is not touched', (_what, change) => {
  expect(findMissingPart({ ...OLD, ...change }, groupM)).toBeUndefined();
});

test('an empty database is not a group to complete', () => {
  expect(findMissingPart(NOTHING, groupM)).toBeUndefined();
  expect(isEmpty(NOTHING)).toBe(true);
});

test('a database with nothing but a person is not empty any more', () => {
  expect(isEmpty({ ...NOTHING, users: groupM.users })).toBe(false);
});
