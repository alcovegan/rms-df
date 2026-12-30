import { decimal, sumOf } from '@rms/domain';

import type { ExactNumber } from '../lib/exact-number.ts';
import { describeChoice as describeChoiceOf } from '../reviews/worth.ts';
import type { Shortage, Shortages, WarehouseShortages } from './ask-shortages.ts';

/** Stays the same while the quantity changes. Another count of the same evening makes another shortage. */
export function keyOf({ countId, stockItemId }: Pick<Shortage, 'countId' | 'stockItemId'>): string {
  return `${countId}/${stockItemId}`;
}

export function keysOf({ warehouses }: Pick<Shortages, 'warehouses'>): string[] {
  return warehouses.flatMap(({ items }) => items.map(keyOf));
}

function sumOfCosts(all: readonly { readonly cost: ExactNumber }[]): ExactNumber {
  return sumOf(all.map(({ cost }) => decimal(cost))).toString() as ExactNumber;
}

/** «Выбрано 2 на 312,48 ₽». Undefined if nothing is. */
export function describeChoice(chosen: readonly Shortage[]): string | undefined {
  return describeChoiceOf(chosen.map(({ cost }) => cost));
}

/** The list as it is right after these were reviewed, so that nobody has to wait for the next answer. */
export function withoutReviewed(shortages: Shortages, reviewed: readonly Pick<Shortage, 'countId' | 'stockItemId'>[]): Shortages {
  const gone = new Set(reviewed.map(keyOf));
  const warehouses = shortages.warehouses.flatMap((warehouse): WarehouseShortages[] => {
    const items = warehouse.items.filter((one) => !gone.has(keyOf(one)));
    return items.length === 0 ? [] : [{ ...warehouse, items, cost: sumOfCosts(items) }];
  });
  return { ...shortages, warehouses, cost: sumOfCosts(warehouses) };
}
