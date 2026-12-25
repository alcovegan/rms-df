import { Decimal as DecimalLibrary } from 'decimal.js';

/**
 * Own constructor, so that nobody can change the precision for the whole process.
 * Significant digits: enough for trillions with more than ten decimal places after a division.
 */
const Exact = DecimalLibrary.clone({ precision: 40 });

const DECIMAL_TEXT = /^-?\d+(\.\d+)?$/;

function parse(text: string): DecimalLibrary {
  // The type is not enough: a number that came from outside would be turned into text without a word.
  if (typeof text !== 'string' || !DECIMAL_TEXT.test(text)) {
    throw new Error(`Expected a decimal number as text, got ${JSON.stringify(text)}`);
  }
  return new Exact(text);
}

/** What becomes of the digits after the last place that is kept. */
export type FractionRounding = 'cut' | 'half_away_from_zero';

/** `-9.5` as -95 tenths. */
function toUnits(value: DecimalLibrary): { readonly units: bigint; readonly places: number } {
  const text = value.toFixed();
  const [, fraction = ''] = text.split('.');
  return { units: BigInt(text.replace('.', '')), places: fraction.length };
}

function absoluteOf(value: bigint): bigint {
  return value < 0n ? -value : value;
}

/**
 * An exact number. Takes only text and other exact numbers: a number of JavaScript has already lost its exact value.
 * Every result is a number: there is neither NaN nor Infinity.
 */
export class Decimal {
  readonly #value: DecimalLibrary;

  private constructor(value: DecimalLibrary) {
    // Zero has no sign: nobody wants to see "-0".
    this.#value = value.isZero() ? value.abs() : value;
  }

  static from(value: Decimal | string): Decimal {
    return value instanceof Decimal ? value : new Decimal(parse(value));
  }

  plus(other: Decimal | string): Decimal {
    return new Decimal(this.#value.plus(Decimal.from(other).#value));
  }

  minus(other: Decimal | string): Decimal {
    return new Decimal(this.#value.minus(Decimal.from(other).#value));
  }

  times(other: Decimal | string): Decimal {
    return new Decimal(this.#value.times(Decimal.from(other).#value));
  }

  dividedBy(other: Decimal | string): Decimal {
    const divisor = Decimal.from(other).#value;
    if (divisor.isZero()) throw new RangeError('Division by zero');
    return new Decimal(this.#value.dividedBy(divisor));
  }

  /**
   * `this x numerator / denominator` with so many decimal places, as if both steps were exact. Two steps one after the
   * other are not: the product may have more digits than a number keeps here, and a rounded quotient may be rounded twice.
   */
  timesFraction(numerator: Decimal | string, denominator: Decimal | string, decimalPlaces: number, rounding: FractionRounding): Decimal {
    const [value, times, by] = [this.#value, Decimal.from(numerator).#value, Decimal.from(denominator).#value].map(toUnits);
    if (!value || !times || !by || by.units === 0n) throw new RangeError('Division by zero');
    const dividend = value.units * times.units * 10n ** BigInt(by.places + decimalPlaces);
    const divisor = by.units * 10n ** BigInt(value.places + times.places);
    // BigInt drops the rest, for negative numbers too.
    const quotient = dividend / divisor;
    const rest = dividend % divisor;
    const isHalf = 2n * absoluteOf(rest) >= absoluteOf(divisor);
    const away = rest < 0n === divisor < 0n ? 1n : -1n;
    const units = rounding === 'half_away_from_zero' && isHalf ? quotient + away : quotient;
    return new Decimal(new Exact(`${units}e-${decimalPlaces}`));
  }

  absolute(): Decimal {
    return new Decimal(this.#value.abs());
  }

  isMoreThan(other: Decimal | string): boolean {
    return this.#value.greaterThan(Decimal.from(other).#value);
  }

  /** Exactly half goes away from zero. */
  roundedTo(decimalPlaces: number): Decimal {
    // ROUND_HALF_UP of decimal.js means "away from zero" for negative numbers too.
    return new Decimal(this.#value.toDecimalPlaces(decimalPlaces, DecimalLibrary.ROUND_HALF_UP));
  }

  /** For showing: rounds and fills up with zeros. */
  toFixed(decimalPlaces: number): string {
    return this.roundedTo(decimalPlaces).#value.toFixed(decimalPlaces);
  }

  /** All digits, never in the form "1e-10". */
  toString(): string {
    return this.#value.toFixed();
  }

  /** The API sends exact numbers as text. */
  toJSON(): string {
    return this.toString();
  }
}

export function decimal(text: string): Decimal {
  return Decimal.from(text);
}
