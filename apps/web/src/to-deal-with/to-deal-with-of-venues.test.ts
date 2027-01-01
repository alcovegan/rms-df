import { expect, test } from 'vitest';

import { toDealWithOfVenues } from './ask-to-deal-with.ts';
import { belowZeroOf, riseOf, unknownOf } from './test-support/to-deal-with.ts';

const all = {
  priceRises: [riseOf({ venueId: 'forest', name: 'Рис' }), riseOf({ venueId: 'river' }), riseOf({ venueId: null })],
  belowZero: [belowZeroOf({ venueId: null }), belowZeroOf({ venueId: 'market', name: 'Соль' })],
  unknownDishes: [unknownOf({ venueId: null }), unknownOf({ venueId: 'river' }), unknownOf({ venueId: 'forest', sum: '7' })],
};

test('a part of the group has only the things of its venues', () => {
  const own = toDealWithOfVenues(all, ['forest', 'market']);
  expect([own.priceRises.map(({ name }) => name), own.belowZero.map(({ name }) => name), own.unknownDishes.map(({ sum }) => sum)]).toEqual([['Рис'], ['Соль'], ['7']]);
});

test('what an earlier server tells without a venue belongs to no part', () => {
  expect(toDealWithOfVenues({ priceRises: [riseOf()], belowZero: [belowZeroOf()], unknownDishes: [] }, ['forest'])).toMatchObject({ priceRises: [], belowZero: [] });
});
