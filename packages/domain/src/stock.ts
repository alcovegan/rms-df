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

/** Money for a quantity. A price that has not been divided yet has no digit too few. */
export interface UndividedPrice {
  readonly cost: Decimal;
  readonly quantity: Decimal;
}

/**
 * Quantity and cost are exact. The average price is never kept: it cannot be multiplied back to the cost. Sales may take
 * more than there is: then both are below zero, and the cost is minus the money of what is lacking.
 */
export interface StockBalance {
  readonly quantity: Decimal;
  readonly cost: Decimal;
  /**
   * The average price since something came in last and there was something in stock after that. Taking does not change an
   * average, it only leaves crumbs whose own price is mostly rounding. Counting does not change it either. Left out as long
   * as it is the balance itself.
   */
  readonly lastPrice?: UndividedPrice;
  /** The price of the last line about a quantity of 0. Only until there has been something in stock. */
  readonly priceOfNothing?: Decimal;
}

const ZERO = decimal('0');
export const NOTHING: StockBalance = { quantity: ZERO, cost: ZERO };

/** The money that leaves the stock has so many decimal places. Everything else follows exactly. */
const MONEY_DECIMAL_PLACES = 10;

function shareOf(money: Decimal, part: Decimal, whole: Decimal): Decimal {
  return money.timesFraction(part, whole, MONEY_DECIMAL_PLACES, 'half_away_from_zero');
}

/** The smaller one of two numbers. */
export function leastOf(one: Decimal, other: Decimal): Decimal {
  return one.isMoreThan(other) ? other : one;
}

/**
 * The last average price: that at which something is taken that is not there. Sales and counts leave it as it is. Undefined
 * if there has never been any.
 */
export function lastPriceOf({ quantity, cost, lastPrice, priceOfNothing }: StockBalance): UndividedPrice | undefined {
  if (lastPrice) return lastPrice;
  if (quantity.isMoreThan(ZERO)) return { quantity, cost };
  return priceOfNothing && { quantity: decimal('1'), cost: priceOfNothing };
}

export interface Inflow {
  readonly balance: StockBalance;
  /**
   * By how much the part that has closed a minus is worth more than the minus was. It belongs to the sales that have made
   * the minus.
   */
  readonly difference: Decimal;
}

/** What comes in closes a minus first, at its own price. What is left of it then has exactly that price. */
export function bringIn(before: StockBalance, quantity: Decimal, cost: Decimal): Inflow {
  const lacking = ZERO.minus(before.quantity);
  if (!lacking.isMoreThan(ZERO)) {
    const balance = { ...before, quantity: before.quantity.plus(quantity), cost: before.cost.plus(cost) };
    return { balance: withoutOldPrices(balance), difference: ZERO };
  }
  const closed = leastOf(quantity, lacking);
  const worth = closed.isMoreThan(ZERO) && quantity.isMoreThan(closed) ? shareOf(cost, closed, quantity) : cost;
  const owed = ZERO.minus(before.cost);
  const paid = lacking.isMoreThan(closed) ? shareOf(owed, closed, lacking) : owed;
  const balance = { ...before, quantity: before.quantity.plus(quantity), cost: before.cost.plus(paid).plus(cost.minus(worth)) };
  return { balance: withoutOldPrices(balance), difference: worth.minus(paid) };
}

function withoutOldPrices(balance: StockBalance): StockBalance {
  const { quantity, cost } = balance;
  return quantity.isMoreThan(ZERO) ? { quantity, cost } : balance;
}

export interface Outflow {
  readonly balance: StockBalance;
  /** The money that has left. */
  readonly cost: Decimal;
}

/**
 * Takes what is there at its average price and the rest at the last one. Neither price is rounded by itself, and whoever
 * takes everything takes the whole cost.
 */
export function takeOut(before: StockBalance, taken: Decimal): Outflow {
  if (!taken.isMoreThan(ZERO)) return { balance: before, cost: ZERO };
  const price = lastPriceOf(before);
  const there = before.quantity.isMoreThan(ZERO) ? before.quantity : ZERO;
  const lacking = taken.minus(there);
  let cost: Decimal;
  if (lacking.isMoreThan(ZERO)) {
    const ofStock = there.isMoreThan(ZERO) ? before.cost : ZERO;
    cost = ofStock.plus(price ? shareOf(price.cost, lacking, price.quantity) : ZERO);
  } else {
    cost = shareOf(before.cost, taken, there);
  }
  const { priceOfNothing } = before;
  const lastPrice = before.lastPrice ?? (there.isMoreThan(ZERO) ? price : undefined);
  return {
    balance: {
      quantity: before.quantity.minus(taken),
      cost: before.cost.minus(cost),
      ...(lastPrice && { lastPrice }),
      ...(priceOfNothing && { priceOfNothing }),
    },
    cost,
  };
}

/** What a count has found. Below zero something is missing, above zero there is too much. */
export interface CountDifference {
  /** What there was by the books right before the count. */
  readonly bookQuantity: Decimal;
  readonly quantityDifference: Decimal;
  readonly costDifference: Decimal;
}

export interface Recount {
  readonly balance: StockBalance;
  readonly difference: CountDifference;
}

/**
 * Afterwards there is exactly what was counted. What is missing leaves with its part of the cost, what is too much comes at
 * the last average price, and a minus is closed with exactly its own money. The last average price stays what it was.
 */
export function recount(before: StockBalance, counted: Decimal): Recount {
  if (ZERO.isMoreThan(counted)) throw new Error('Nobody can count less than nothing');
  const { quantity, cost } = before;
  const quantityDifference = counted.minus(quantity);
  if (!quantityDifference.absolute().isMoreThan(ZERO)) {
    return { balance: before, difference: { bookQuantity: quantity, quantityDifference, costDifference: ZERO } };
  }
  const price = lastPriceOf(before);
  const worthOf = (units: Decimal): Decimal => (price ? shareOf(price.cost, units, price.quantity) : ZERO);
  let costAfter: Decimal;
  if (quantity.isMoreThan(counted)) costAfter = cost.minus(shareOf(cost, quantity.minus(counted), quantity));
  else if (ZERO.isMoreThan(quantity)) costAfter = worthOf(counted);
  else costAfter = cost.plus(worthOf(quantityDifference));
  return {
    balance: {
      quantity: counted,
      cost: costAfter,
      ...(price && { lastPrice: price }),
    },
    difference: { bookQuantity: quantity, quantityDifference, costDifference: costAfter.minus(cost) },
  };
}

/** A line of a document. Nobody has seen the item yet if there is no balance. */
export function addMovement(balance: StockBalance | undefined, { kind, quantity, price }: StockMovement): Inflow {
  if (ZERO.isMoreThan(quantity) || ZERO.isMoreThan(price)) {
    throw new Error('A quantity and a price cannot be less than zero');
  }
  if (kind === 'stocktake' && balance) throw new Error('An opening balance can only be the first movement of an item');
  const before = balance ?? NOTHING;
  const isAboutNothing = !quantity.isMoreThan(ZERO) && lastPriceIsUnknown(before);
  return bringIn(isAboutNothing ? { ...before, priceOfNothing: price } : before, quantity, quantity.times(price));
}

/** Whether there has never been anything in stock. */
function lastPriceIsUnknown({ quantity, lastPrice }: StockBalance): boolean {
  return !lastPrice && !quantity.isMoreThan(ZERO);
}

/** Balance of one item after movements in the order of happening. Without any movements there is nothing. */
export function balanceAfter(movements: readonly StockMovement[]): StockBalance {
  return movements.reduce<StockBalance | undefined>((balance, movement) => addMovement(balance, movement).balance, undefined) ?? NOTHING;
}

/** Exact up to the precision of a division. Below zero it is the last one. Nobody can tell the price of nothing. */
export function averagePriceOf(balance: StockBalance): Decimal | undefined {
  const { quantity, cost } = balance;
  if (!quantity.absolute().isMoreThan(ZERO)) return undefined;
  const price = quantity.isMoreThan(ZERO) ? { quantity, cost } : lastPriceOf(balance);
  return price ? price.cost.dividedBy(price.quantity) : ZERO;
}
