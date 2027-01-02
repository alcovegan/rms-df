import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { describeGrowth, describeReceipts, groupByWarehouse } from './describe-rise.ts';
import { riseOf } from './test-support/to-deal-with.ts';

const NOW = new Date('2026-12-26T12:00:00.000Z');
const plain = (text: string | undefined): string | undefined => text?.replaceAll(/\s/g, ' ');

beforeEach(() => vi.stubEnv('TZ', 'Europe/Moscow'));
afterEach(() => vi.unstubAllEnvs());

test('from which price to which, and by how much', () => {
  expect(plain(describeGrowth(riseOf()))).toBe('Было 340 ₽, стало 386 ₽ за кг, +13,5 %');
  expect(plain(describeGrowth(riseOf({ earlierPrice: '10', price: '12.35', percent: '23.5', unit: 'piece' })))).toBe('Было 10 ₽, стало 12,35 ₽ за шт, +23,5 %');
});

test.each([
  [1, '2026-12-24T11:05:00.000Z', 'Поставка 24 декабря'],
  [1, '2026-12-23T21:30:00.000Z', 'Поставка 24 декабря'],
  [3, '2026-12-10T07:00:00.000Z', '3 поставки с 10 декабря'],
  [12, '2025-12-30T07:00:00.000Z', '12 поставок с 30 декабря 2025'],
  [21, '2026-12-01T07:00:00.000Z', '21 поставка с 1 декабря'],
])('%d receipts since %s', (receipts, since, words) => {
  expect(plain(describeReceipts({ receipts, since }, NOW))).toBe(words);
});

test('by warehouse, the one with the largest sum first, and in it the order of the server', () => {
  const [large, small] = [riseOf({ extraCost: '100' }), riseOf({ stockItemId: 'salt', extraCost: '50.5' })];
  const elsewhere = { warehouseId: 'sushi', warehouseName: 'Склад суши', venueName: null };
  const [middle, least] = [riseOf({ ...elsewhere, extraCost: '90' }), riseOf({ ...elsewhere, stockItemId: 'salt', extraCost: '70' })];
  const groups = groupByWarehouse([large, middle, least, small]);
  expect(groups.map(({ warehouseId, venueName, worth, items }) => [warehouseId, venueName, plain(worth), items])).toEqual([
    ['sushi', null, '160,00 ₽', [middle, least]],
    ['warehouse', 'Пицца на Речной', '150,50 ₽', [large, small]],
  ]);
  expect(groupByWarehouse([])).toEqual([]);
  expect(groupByWarehouse([riseOf({ venueId: 'river' }), riseOf({ ...elsewhere, venueId: null })]).map(({ venueId }) => venueId)).toEqual(['river', null]);
  expect(groupByWarehouse([riseOf({ cityName: 'Приозёрск' })])).toMatchObject([{ venueName: 'Пицца на Речной', cityName: 'Приозёрск' }]);
});
