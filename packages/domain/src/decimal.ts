import { Decimal } from 'decimal.js';

/**
 * Own constructor, so that nobody can change the precision for the whole process.
 * Significant digits: enough for trillions with more than ten decimal places after a division.
 */
const ExactDecimal = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

const DECIMAL_TEXT = /^-?\d+(\.\d+)?$/;

export type { Decimal };

/** Takes text only: a JavaScript number has already lost its exact value. */
export function decimal(text: string): Decimal {
  if (!DECIMAL_TEXT.test(text)) throw new Error(`Expected a decimal number, got "${text}"`);
  return new ExactDecimal(text);
}
