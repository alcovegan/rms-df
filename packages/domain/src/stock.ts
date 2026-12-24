import { type Decimal, decimal } from './decimal.ts';

/** What happened to an item of the stock. A stocktake with a price is its opening balance. */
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

const NOTHING: StockBalance = { quantity: decimal('0'), cost: decimal('0') };

/** One line of a document together with its place among all the others. */
export interface RecordedMovement extends StockMovement {
  readonly stockItemId: string;
  readonly happenedAt: Date;
  /** Grows with every recorded document. */
  readonly recordingOrder: number;
  readonly lineNumber: number;
}

export type MovementRefusal =
  /** An opening balance of an item that has movements already. */
  | 'not_first_stocktake'
  /** A receipt that happened before the opening balance: the goods have been counted there. */
  | 'before_first_stocktake';

function compareMovements(one: RecordedMovement, other: RecordedMovement): number {
  return (
    one.happenedAt.getTime() - other.happenedAt.getTime() ||
    one.recordingOrder - other.recordingOrder ||
    one.lineNumber - other.lineNumber
  );
}

function addMovement(balance: StockBalance | undefined, { kind, quantity, price }: StockMovement): StockBalance {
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

/** Balances of all items of one warehouse out of its documents (docs/adr/0005). The movements may come in any order. */
export function calculateStock(movements: readonly RecordedMovement[]): Map<string, StockBalance> {
  const byItem = Map.groupBy(movements, ({ stockItemId }) => stockItemId);
  return new Map([...byItem].map(([stockItemId, own]) => [stockItemId, balanceAfter(own.toSorted(compareMovements))]));
}

function findRefusal(recorded: readonly RecordedMovement[], next: readonly RecordedMovement[]): MovementRefusal | undefined {
  for (const movement of next) {
    const earlier = recorded.filter(({ stockItemId }) => stockItemId === movement.stockItemId);
    if (movement.kind === 'stocktake') {
      if (earlier.length > 0) return 'not_first_stocktake';
      continue;
    }
    const opening = earlier.find(({ kind }) => kind === 'stocktake');
    if (opening && movement.happenedAt < opening.happenedAt) return 'before_first_stocktake';
  }
  return undefined;
}

export type RecordingResult =
  | { readonly refusal: MovementRefusal; readonly balances?: undefined }
  | { readonly refusal?: undefined; readonly balances: Map<string, StockBalance> };

/**
 * What becomes of the items of a document if it is recorded after everything else in the same warehouse. They are
 * calculated anew from all of their movements, because the document may have happened before some of them.
 */
export function recordMovements(recorded: readonly RecordedMovement[], next: readonly RecordedMovement[]): RecordingResult {
  const items = new Set(next.map(({ stockItemId }) => stockItemId));
  const earlier = recorded.filter(({ stockItemId }) => items.has(stockItemId));
  const refusal = findRefusal(earlier, next);
  return refusal === undefined ? { balances: calculateStock([...earlier, ...next]) } : { refusal };
}
