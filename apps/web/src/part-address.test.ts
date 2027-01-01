import { expect, test } from 'vitest';

import { pageOfPartAddress, partPageInAddress, stockAddress, warehouseInAddress } from './addresses.ts';

const CITY = '019b7000-0000-7000-8000-000000010001';
const TWO_BRANDS = '019b7000-0000-7000-8000-000000010201+019b7000-0000-7000-8000-000000010203';

test('a city and a set of brands have addresses of their own, and so have their lists', () => {
  expect(pageOfPartAddress({ grouping: 'city', id: CITY })).toBe(`/cities/${CITY}`);
  expect(pageOfPartAddress({ grouping: 'city', id: CITY }, 'shortages')).toBe(`/cities/${CITY}/shortages`);
  expect(pageOfPartAddress({ grouping: 'brand', id: TWO_BRANDS }, 'price-rises')).toBe(`/brands/${TWO_BRANDS}/price-rises`);
});

test.each([
  [{ grouping: 'city', id: CITY, page: 'morning' }],
  [{ grouping: 'brand', id: TWO_BRANDS, page: 'shortages' }],
  [{ grouping: 'brand', id: 'none', page: 'price-rises' }],
] as const)('%j is read back', (part) => {
  expect(partPageInAddress(pageOfPartAddress(part, part.page))).toEqual(part);
});

test('a copied address may be written in another way', () => {
  expect(partPageInAddress(`/brands/${TWO_BRANDS.replace('+', '%2B')}`)).toMatchObject({ id: TWO_BRANDS });
  expect(partPageInAddress(`/cities/${CITY}/`)).toMatchObject({ id: CITY, page: 'morning' });
  expect(partPageInAddress('/brands/019B')).toMatchObject({ id: '019b' });
  expect(partPageInAddress('/cities/100%')).toMatchObject({ id: '100%' });
});

test.each(['/', '/cities', '/cities/', '/cities//shortages', `/cities/${CITY}/stock`, `/cities/${CITY}/shortages/1`, '/venues/1/plan', '/citiesandmore/1'])('%s names no part', (address) => {
  expect(partPageInAddress(address)).toBeUndefined();
});

test('the address of the stock names a warehouse, and without one it names none', () => {
  const address = stockAddress('019b7000-0000-7000-8000-000000000402');
  expect(address).toBe('/stock?warehouse=019b7000-0000-7000-8000-000000000402');
  expect(warehouseInAddress(new URL(address, 'http://rms').search)).toBe('019b7000-0000-7000-8000-000000000402');
  expect([warehouseInAddress(''), warehouseInAddress('?warehouse=')]).toEqual([undefined, undefined]);
});
