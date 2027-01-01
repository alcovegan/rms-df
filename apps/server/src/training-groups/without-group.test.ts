import { expect, test } from 'vitest';

import { groupC } from './group-c.ts';
import { isWithoutGroup, type TrainingGroup } from './group-content.ts';

const NOTHING: TrainingGroup = { cities: [], legalEntities: [], brands: [], venues: [], venueBrands: [], warehouses: [], users: [], stockItems: [] };

test('a database with nothing but people has no group yet: the first owner comes before everything else', () => {
  expect(isWithoutGroup(NOTHING)).toBe(true);
  expect(isWithoutGroup({ ...NOTHING, users: [{ id: 'vera', name: 'Вера', position: 'владелец' }] })).toBe(true);
});

test.each(['cities', 'legalEntities', 'brands', 'venues', 'warehouses', 'stockItems'] as const)('%s are a part of one', (part) => {
  expect(isWithoutGroup({ ...NOTHING, [part]: groupC[part]?.slice(0, 1) })).toBe(false);
});
