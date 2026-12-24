import type { Decimal } from './decimal.ts';

export const KOPECK_DECIMAL_PLACES = 2;

/** Exactly half a kopeck goes away from zero. Only shown numbers are rounded, never the stored ones. */
export function roundToKopecks(amount: Decimal): Decimal {
  return amount.roundedTo(KOPECK_DECIMAL_PLACES);
}

export const WRONG_TYPE: number = 'text';
