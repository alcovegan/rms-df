import { type Decimal, decimal } from './decimal.ts';

/** What brings an item into the stock at a price. A stocktake with a price is its opening balance. */
export const MOVEMENT_KINDS = ['goods_receipt', 'stocktake'] as const;
export type MovementKind = (typeof MOVEMENT_KINDS)[number];

export interface StockMovement {
  readonly kind: MovementKind;
  readonly quantity: Decimal;
  /** For a unit. */
  readonly price: Decimal;
}

/** Both numbers are exact. The average price is never kept: it cannot be multiplied back to the cost. */
export interface StockBalance {
  readonly quantity: Decimal;
  readonly cost: Decimal;
}

export const NOTHING: StockBalance = { quantity: decimal('0'), cost: decimal('0') };

/** A balance after one more movement. Nobody has seen the item yet if there is no balance. */
export function addMovement(balance: StockBalance | undefined, { kind, quantity, price }: StockMovement): StockBalance {
  if (decimal('0').isMoreThan(quantity) || decimal('0').isMoreThan(price)) {
    throw new Error('A quantity and a price cannot be less than zero');
  }
  if (kind === 'stocktake' && balance) throw new Error('An opening balance can only be the first movement of an item');
  const before = balance ?? NOTHING;
  return { quantity: before.quantity.plus(quantity), cost: before.cost.plus(quantity.times(price)) };
}

/** Balance of one item after movements in the order of happening. Without any movements there is nothing. */
export function balanceAfter(movements: readonly StockMovement[]): StockBalance {
  return movements.reduce<StockBalance | undefined>(addMovement, undefined) ?? NOTHING;
}

/** Exact up to the precision of a division. Nobody can tell the price of nothing. */
export function averagePriceOf({ quantity, cost }: StockBalance): Decimal | undefined {
  return quantity.absolute().isMoreThan('0') ? cost.dividedBy(quantity) : undefined;
}
