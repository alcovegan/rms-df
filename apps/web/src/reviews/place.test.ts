import { expect, test } from 'vitest';

import { describePlace, listPlace } from './place.ts';

test('warehouse, venue and city, without what there is not', () => {
  expect(describePlace({ warehouseName: 'Кухня', venueName: 'Самовар', cityName: 'Бор' })).toBe('Кухня, Самовар, Бор');
  expect(describePlace({ warehouseName: 'Кухня', venueName: 'Самовар', cityName: null })).toBe('Кухня, Самовар');
  expect(describePlace({ warehouseName: 'Общий склад', venueName: null })).toBe('Общий склад');
  expect(listPlace(null, undefined)).toBe('');
});
