import { expect, test } from 'vitest';

import type { Shortages } from './ask-shortages.ts';
import { shortagesOfVenues } from './chosen-shortages.ts';
import { largestOf } from './describe-shortage.ts';
import { shortageOf } from './test-support/shortages.ts';

const [MORNING, NOON, EVENING] = ['2026-12-30T07:00:00.000Z', '2026-12-31T09:00:00.000Z', '2026-12-31T18:00:00.000Z'];
const warehouse = (venueId: string | null, cost: `${number}`) => ({ warehouseId: `of ${venueId}`, warehouseName: 'Кухня', venueId, venueName: venueId, cityName: 'Бор', cost, items: [shortageOf({ cost })] });
const ALL: Shortages = {
  cost: '1000.4827586207',
  lastCountAt: EVENING,
  lastCounts: [{ venueId: 'river', at: EVENING }, { venueId: null, at: EVENING }, { venueId: 'forest', at: NOON }, { venueId: 'market', at: MORNING }],
  warehouses: [warehouse('river', '600'), warehouse(null, '200'), warehouse('forest', '100.1'), warehouse('market', '100.3827586207')],
};

test('a part of the group has the shortages of its venues, their exact sum and its own last count', () => {
  const own = shortagesOfVenues(ALL, ['market', 'forest', 'station']);
  expect(own).toMatchObject({ cost: '200.4827586207', lastCountAt: NOON, warehouses: [{ venueId: 'forest' }, { venueId: 'market' }] });
});

test('where nobody has counted, a count elsewhere is no count', () => {
  expect(shortagesOfVenues(ALL, ['station'])).toMatchObject({ cost: '0', lastCountAt: null, warehouses: [] });
});

test('an earlier server does not tell the venue, so nothing is taken for the part', () => {
  const { lastCounts: _lastCounts, ...earlier } = ALL;
  expect(shortagesOfVenues({ ...earlier, warehouses: [{ warehouseId: 'a', warehouseName: 'Кухня', venueName: 'forest', cost: '1', items: [] }] }, ['forest'])).toMatchObject({ cost: '0', lastCountAt: null, warehouses: [] });
});

test('the largest ones know where they are', () => {
  expect(largestOf(ALL, 1)).toMatchObject([{ warehouseName: 'Кухня', venueName: 'river', cityName: 'Бор' }]);
});
