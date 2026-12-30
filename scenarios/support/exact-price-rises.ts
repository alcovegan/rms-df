import { allDigits, divide, type Fraction, fraction, isMore, kopecks, minus, percent, sumOf, times } from './exact-morning.js';

/**
 * Whether the receipts of one item in one warehouse say that it has become dearer, calculated without the code of the product
 * and with fractions of whole numbers.
 */
export interface PricedReceipt {
  readonly price: Fraction;
  readonly quantity: Fraction;
  /** Somebody has reviewed a rise whose last receipt was this one, or it is the last one before the days that count. */
  readonly isReviewed: boolean;
}

export interface ExactRise {
  /** The place of the receipt that it began with. */
  readonly first: number;
  /** Of the receipt right before that one. */
  readonly earlierPrice: Fraction;
  /** Of the last receipt. */
  readonly price: Fraction;
  /** By how much all receipts since then were dearer. */
  readonly extraCost: Fraction;
}

/** 10 % more, and that itself is not enough. */
const THRESHOLD: Fraction = { top: 11n, bottom: 10n };
const HUNDRED: Fraction = { top: 100n, bottom: 1n };
const NOTHING: Fraction = { top: 0n, bottom: 1n };

/** Whether a price is so much above an earlier one that people should look at it. Something that came for nothing is no measure. */
function isRise(price: Fraction, earlier: Fraction): boolean {
  return isMore(earlier, NOTHING) && isMore(price, times(earlier, THRESHOLD));
}

/** The one that is open now. The receipts are in the order of happening. */
export function exactRise(receipts: readonly PricedReceipt[]): ExactRise | null {
  let open: { readonly first: number; readonly earlierPrice: Fraction } | null = null;
  const reviewed = receipts.findLastIndex(({ isReviewed }) => isReviewed);
  for (let place = Math.max(reviewed, 0) + 1; place < receipts.length; place += 1) {
    const [before, now] = [receipts[place - 1], receipts[place]];
    if (!before || !now) throw new Error('There is a receipt at every place');
    if (open !== null) open = isRise(now.price, open.earlierPrice) ? open : null;
    else if (isRise(now.price, before.price)) open = { first: place, earlierPrice: before.price };
  }
  const last = receipts.at(-1);
  if (open === null || !last) return null;
  const { first, earlierPrice } = open;
  const extraCost = sumOf(receipts.slice(first).map(({ price, quantity }) => times(minus(price, earlierPrice), quantity)));
  return { first, earlierPrice, price: last.price, extraCost };
}

/** «13.5»: by how much the price has grown. */
export function riseInPercent({ price, earlierPrice }: Pick<ExactRise, 'price' | 'earlierPrice'>): string {
  return percent(divide(times(minus(price, earlierPrice), HUNDRED), earlierPrice));
}

/** The server keeps so many places of a price that does not end, and drops the rest. */
const PRICE_PLACES = 10;

/** A price as the server tells it: 320 / 3 is `106.6666666666`. */
export function shownPriceOf({ top, bottom }: Fraction): string {
  const size = 10n ** BigInt(PRICE_PLACES);
  return allDigits({ top: (top * size) / bottom, bottom: size });
}

/** One receipt as the calculation `price-rises` takes it: the money, because a price need not end. */
export interface GivenReceipt {
  readonly cost: string;
  readonly quantity: string;
  readonly isReviewed: boolean;
}
export interface AnsweredRise {
  readonly first: number;
  readonly earlierPrice: string;
  readonly price: string;
  readonly percent: string;
  readonly extraCost: string;
}

export function toPriced({ cost, quantity, isReviewed }: GivenReceipt): PricedReceipt {
  return { price: divide(fraction(cost), fraction(quantity)), quantity: fraction(quantity), isReviewed };
}

/** The answer of the calculation `price-rises`. */
export function answerOfRise(receipts: readonly GivenReceipt[]): { readonly rise: AnsweredRise | null } {
  const rise = exactRise(receipts.map(toPriced));
  if (rise === null) return { rise: null };
  return { rise: { first: rise.first, earlierPrice: kopecks(rise.earlierPrice), price: kopecks(rise.price), percent: riseInPercent(rise), extraCost: kopecks(rise.extraCost) } };
}
