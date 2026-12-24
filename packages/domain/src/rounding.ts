import { Decimal } from 'decimal.js';

const KOPECK_DECIMAL_PLACES = 2;

/** Exactly half a kopeck goes away from zero. Only shown numbers are rounded, never the stored ones. */
export function roundToKopecks(amount: Decimal): Decimal {
  // ROUND_HALF_UP of decimal.js means "away from zero" for negative numbers too.
  const rounded = amount.toDecimalPlaces(KOPECK_DECIMAL_PLACES, Decimal.ROUND_HALF_UP);
  return rounded.isZero() ? rounded.abs() : rounded;
}
