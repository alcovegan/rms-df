import type { ExactNumber } from '../lib/exact-number.ts';
import { type AgreedPrice, findPricesInForce, type SuppliersReport } from './ask-suppliers.ts';
import { findPriceOf } from './entered-order.ts';

/** The prices at which the last order was refused, because at least one of them is not in force any more. */
export interface RefusedPrices {
  readonly supplierId: string;
  readonly prices: readonly {
    readonly id: string;
    readonly stockItemId: string;
    /** Not known after the page was loaded again. */
    readonly price: ExactNumber | undefined;
  }[];
}

/** Whether the page still has all the prices from before that refusal. The server knows another one. */
export function arePricesOutdated(report: SuppliersReport, refused: RefusedPrices | undefined): boolean {
  if (!refused) return false;
  const inForce = findPricesInForce(report, refused.supplierId);
  return refused.prices.every(({ id, stockItemId }) => findPriceOf(inForce, stockItemId)?.id === id);
}

/** What the person has seen before the price of the item changed. Undefined if it is still the same. */
export function findEarlierPrice(refused: RefusedPrices | undefined, supplierId: string, current: AgreedPrice | undefined): ExactNumber | undefined {
  if (!current || refused?.supplierId !== supplierId) return undefined;
  const seen = refused.prices.find(({ stockItemId }) => stockItemId === current.stockItemId);
  return seen && seen.id !== current.id && seen.price !== current.price ? seen.price : undefined;
}
