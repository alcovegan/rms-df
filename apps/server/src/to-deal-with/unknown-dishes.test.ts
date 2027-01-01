import { expect, test } from 'vitest';

import { type DishRow, groupByTill } from './unknown-dishes.ts';

const sold = (changes: Partial<DishRow>): DishRow => ({ pointOfSaleId: 'till', pointOfSaleName: 'Касса', venueId: 'venue', venueName: 'Лукошко', cityName: 'Приозёрск', dishCode: '1', dishName: 'Плов', quantity: '2.0', sum: '500.00', lastDay: '2026-12-20', ...changes });

test('the dishes of one till are one row with their sum and the last day of all of them', () => {
  expect(groupByTill([sold({}), sold({ dishCode: '2', dishName: 'Чай', quantity: '1', sum: '80.5', lastDay: '2026-12-23' })])).toEqual([
    {
      pointOfSaleName: 'Касса',
      venueId: 'venue',
      venueName: 'Лукошко',
      cityName: 'Приозёрск',
      dishes: [
        { dishCode: '1', dishName: 'Плов', quantity: '2', sum: '500' },
        { dishCode: '2', dishName: 'Чай', quantity: '1', sum: '80.5' },
      ],
      sum: '580.5',
      lastDay: '2026-12-23',
    },
  ]);
});

test('two tills that RMS does not know are not thrown together', () => {
  const unknown = { pointOfSaleName: null, venueId: null, venueName: null, cityName: null };
  expect(groupByTill([sold({ ...unknown, pointOfSaleId: 'one' }), sold({ ...unknown, pointOfSaleId: 'other' })])).toHaveLength(2);
});

test('what the till has told without a code and a name is there too, with empty texts', () => {
  expect(groupByTill([sold({ dishCode: null, dishName: null })])).toMatchObject([{ dishes: [{ dishCode: '', dishName: '', sum: '500' }], sum: '500' }]);
});
