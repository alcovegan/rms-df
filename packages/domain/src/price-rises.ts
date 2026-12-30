import { type Decimal, decimal } from './decimal.ts';
import { sumOf } from './sums.ts';

/** Prices are compared as whole numbers of money and quantity: more than 11 / 10 of the earlier one is a rise. */
const [THRESHOLD_NUMERATOR, THRESHOLD_DENOMINATOR] = ['11', '10'] as const;
const PERCENT_DECIMAL_PLACES = 1;
/** Of a price that may not end. The rest is cut. */
const PRICE_DECIMAL_PLACES = 10;
/** A price of ten places times a quantity of three: money that ends keeps all of its digits. */
const EXTRA_COST_DECIMAL_PLACES = 13;
const NOTHING = decimal('0');

/** What one receipt has brought of one item, all of its lines together. The quantity is above 0. */
export interface ReceiptOfItem {
  readonly cost: Decimal;
  readonly quantity: Decimal;
  /** Somebody has reviewed a rise that ended with this receipt. From then on the comparison begins with it. */
  readonly isReviewed: boolean;
}

export interface PriceRise {
  /** The place of the receipt that it began with. All later ones belong to it. */
  readonly first: number;
  /** Of the receipt right before it, at most ten decimal places. */
  readonly earlierPrice: Decimal;
  /** Of the last receipt, at most ten decimal places. */
  readonly price: Decimal;
  /** Rounded to one decimal place. */
  readonly percent: Decimal;
  /** So much less all receipts since then would have cost at the earlier price. */
  readonly extraCost: Decimal;
}

/** The price of a receipt. One that does not end is cut after ten places. */
export function receiptPriceOf({ cost, quantity }: Pick<ReceiptOfItem, 'cost' | 'quantity'>): Decimal {
  return cost.timesFraction('1', quantity, PRICE_DECIMAL_PLACES, 'cut');
}

/** Whether a price is so much above an earlier one that people should look at it. What came for nothing is no measure. */
function isMuchDearer(now: ReceiptOfItem, earlier: ReceiptOfItem): boolean {
  return earlier.cost.isMoreThan(NOTHING) && now.cost.times(earlier.quantity).times(THRESHOLD_DENOMINATOR).isMoreThan(earlier.cost.times(now.quantity).times(THRESHOLD_NUMERATOR));
}

/** The place of the receipt that the open rise began with. */
function findBeginning(receipts: readonly ReceiptOfItem[]): number | undefined {
  let beginning: number | undefined;
  let measure: ReceiptOfItem | undefined;
  for (const [place, receipt] of receipts.entries()) {
    // As long as a rise is open, everything is compared with the price from before it.
    if (receipt.isReviewed || !measure || !isMuchDearer(receipt, measure)) {
      beginning = undefined;
      measure = receipt;
    } else beginning ??= place;
  }
  return beginning;
}

/** Whether an item has become dearer in a warehouse, and nobody has reviewed it. Its receipts are in the order of happening. */
export function findPriceRise(receipts: readonly ReceiptOfItem[]): PriceRise | undefined {
  const first = findBeginning(receipts);
  const [earlier, last] = [first === undefined ? undefined : receipts[first - 1], receipts.at(-1)];
  if (first === undefined || !earlier || !last) return undefined;
  const own = receipts.slice(first);
  const [cost, quantity] = [sumOf(own.map((receipt) => receipt.cost)), sumOf(own.map((receipt) => receipt.quantity))];
  const earlierCostOfLast = earlier.cost.times(last.quantity);
  return {
    first,
    earlierPrice: receiptPriceOf(earlier),
    price: receiptPriceOf(last),
    percent: last.cost.times(earlier.quantity).minus(earlierCostOfLast).timesFraction('100', earlierCostOfLast, PERCENT_DECIMAL_PLACES, 'half_away_from_zero'),
    extraCost: cost.times(earlier.quantity).minus(earlier.cost.times(quantity)).timesFraction('1', earlier.quantity, EXTRA_COST_DECIMAL_PLACES, 'cut'),
  };
}
