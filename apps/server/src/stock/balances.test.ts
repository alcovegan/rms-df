import { decimal, type StockBalance } from '@rms/domain';
import { expect, test } from 'vitest';

import type { StoredBalance } from '../database/schema.ts';
import { countDifferences, describeStock } from './balances.ts';

const CALCULATED = new Map<string, StockBalance>([
  ['chicken', { quantity: decimal('14.5'), cost: decimal('5120') }],
  ['cream', { quantity: decimal('0.375'), cost: decimal('100.005') }],
]);
/** The database may keep zeros at the end. */
const STORED: readonly StoredBalance[] = [
  { stockItemId: 'chicken', quantity: '14.500', cost: '5120.00000' },
  { stockItemId: 'cream', quantity: '0.375', cost: '100.005' },
];

test.each<[string, readonly StoredBalance[], number]>([
  ['the same balances', STORED, 0],
  ['the smallest difference in a cost', [{ stockItemId: 'chicken', quantity: '14.5', cost: '5119.99999' }, ...STORED.slice(1)], 1],
  ['the smallest difference in a quantity', [{ stockItemId: 'chicken', quantity: '14.501', cost: '5120' }, ...STORED.slice(1)], 1],
  ['a balance that no document knows', [...STORED, { stockItemId: 'egg', quantity: '1', cost: '1' }], 1],
  ['nothing at all', [], 2],
])('%s: %#', (_what, stored, expected) => {
  expect(countDifferences(stored, CALCULATED)).toBe(expected);
});

test('the stock is told in the order of the items, only the average price is rounded', () => {
  const items = [
    { id: 'cream', name: 'Сливки 33%', unit: 'l' },
    { id: 'chicken', name: 'Куриное филе', unit: 'kg' },
    { id: 'egg', name: 'Яйцо', unit: 'piece' },
  ] as const;

  expect(describeStock(items, STORED)).toEqual([
    { stockItemId: 'cream', name: 'Сливки 33%', unit: 'l', quantity: '0.375', cost: '100.005', averagePrice: '266.68' },
    { stockItemId: 'chicken', name: 'Куриное филе', unit: 'kg', quantity: '14.5', cost: '5120', averagePrice: '353.10' },
  ]);
});

test('nothing in stock has no average price', () => {
  const items = [{ id: 'egg', name: 'Яйцо', unit: 'piece' }] as const;

  expect(describeStock(items, [{ stockItemId: 'egg', quantity: '0', cost: '0' }])).toMatchObject([{ averagePrice: null }]);
});
