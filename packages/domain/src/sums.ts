import { type Decimal, decimal } from './decimal.ts';

/** Exact, without rounding. Nothing adds up to zero. */
export function sumOf(amounts: readonly Decimal[]): Decimal {
  return amounts.reduce((total, amount) => total.plus(amount), decimal('0'));
}
