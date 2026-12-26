import type { ExactNumber } from '../lib/exact-number.ts';
import { type AgreedPrice, findPricesInForce, type SuppliersReport } from './ask-suppliers.ts';
import { type EnteredOrderLine, findPriceOf } from './entered-order.ts';

/** The prices at which the last order was refused, because at least one of them is not in force any more. */
export interface RefusedPrices {
  readonly supplierId: string;
  readonly prices: readonly { readonly id: string; readonly stockItemId: string }[];
}

/** Whether the page still has all the prices from before that refusal. The server knows another one. */
export function arePricesOutdated(report: SuppliersReport, refused: RefusedPrices | undefined): boolean {
  if (!refused) return false;
  const inForce = findPricesInForce(report, refused.supplierId);
  return refused.prices.every(({ id, stockItemId }) => findPriceOf(inForce, stockItemId)?.id === id);
}

/** What the person has seen before the price of the line changed. Undefined if it is still the same. */
export function findEarlierPrice({ seenPrice, earlierPrice }: Partial<EnteredOrderLine> = {}, current: AgreedPrice | undefined): ExactNumber | undefined {
  const earlier = seenPrice && seenPrice.id !== current?.id ? seenPrice.price : earlierPrice;
  return earlier === current?.price ? undefined : earlier;
}
