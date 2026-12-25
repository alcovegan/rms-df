import { type DatedRecipe, recipeInForce } from './recipes.ts';

/** A price agreed with a supplier begins like a recipe, and it may also end. */
export interface AgreedTerm extends DatedRecipe {
  /** The last day, it still belongs to the term. Null: without an end. */
  readonly validTo: string | null;
}

/**
 * Out of the prices of one item with one supplier, in any order. If the latest one that has begun is over, there is none:
 * an earlier one never comes back.
 */
export function agreedPriceInForce<T extends AgreedTerm>(prices: readonly T[], day: string): T | undefined {
  const latest = recipeInForce(prices, day);
  return latest && (latest.validTo === null || latest.validTo >= day) ? latest : undefined;
}

/** The one in force on the day and then those that begin later, each the one in force on its first day. */
export function agreedPricesFrom<T extends AgreedTerm>(prices: readonly T[], day: string): T[] {
  const laterDays = new Set(prices.map(({ validFrom }) => validFrom).filter((validFrom) => validFrom > day));
  return [day, ...[...laterDays].toSorted()].map((one) => agreedPriceInForce(prices, one)).filter((price) => price !== undefined);
}
