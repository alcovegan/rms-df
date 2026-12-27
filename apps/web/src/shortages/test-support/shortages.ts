import type { Shortage, Shortages } from '../ask-shortages.ts';

/** 0.8 kg of chicken for 282.48, counted on 26 December, two weeks after the count before. */
export function shortageOf(changes: Partial<Shortage> = {}): Shortage {
  return {
    countId: 'count',
    stockItemId: 'chicken',
    name: 'Куриное филе',
    unit: 'kg',
    quantity: '0.8',
    cost: '282.4827586207',
    countedAt: '2026-12-26T09:20:00.000Z',
    userName: 'Анна Волкова',
    since: { at: '2026-12-12T18:00:00.000Z', isFirst: false },
    previousSurplus: null,
    nextSurplus: null,
    countsTogether: 1,
    reviewedBefore: null,
    ...changes,
  };
}

/** Every list is a warehouse of its own: `warehouse 1`, `warehouse 2` and so on. */
export function shortagesIn(...lists: readonly (readonly Shortage[])[]): Shortages {
  return {
    cost: '0',
    lastCountAt: '2026-12-26T09:20:00.000Z',
    warehouses: lists.map((items, index) => ({ warehouseId: `warehouse ${index + 1}`, warehouseName: `Склад ${index + 1}`, venueName: null, cost: '0', items: [...items] })),
  };
}
