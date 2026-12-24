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
