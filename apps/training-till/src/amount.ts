/// <reference lib="es2026.json" />

/**
 * An exact decimal number: `units` divided by ten to the power of `places`. Numbers of JavaScript would add up
 * 0.1 and 0.2 to 0.30000000000000004, and the till must not be blamed for mistakes that a real one does not make.
 */
export interface Amount {
  readonly units: bigint;
  readonly places: number;
}

const AMOUNT_TEXT = /^(-?\d+)(?:\.(\d+))?$/;

export const ZERO: Amount = { units: 0n, places: 0 };

export function isAmountText(value: unknown): value is string {
  return typeof value === 'string' && AMOUNT_TEXT.test(value);
}

export function parseAmount(text: string): Amount {
  const [, whole, fraction = ''] = AMOUNT_TEXT.exec(text) ?? [];
  if (whole === undefined) throw new Error(`Expected a decimal number, got "${text}"`);
  return { units: BigInt(whole + fraction), places: fraction.length };
}

export function add(one: Amount, other: Amount): Amount {
  const places = Math.max(one.places, other.places);
  const unitsOf = (amount: Amount) => amount.units * 10n ** BigInt(places - amount.places);
  return { units: unitsOf(one) + unitsOf(other), places };
}

/** A number for `JSON.stringify` with exactly the needed digits, as iiko writes it: 350.5, not 350.50. */
export function toJsonNumber({ units, places }: Amount): unknown {
  const digits = String(units < 0n ? -units : units).padStart(places + 1, '0');
  const whole = digits.slice(0, digits.length - places);
  const fraction = digits.slice(digits.length - places).replace(/0+$/, '');
  return JSON.rawJSON(`${units < 0n ? '-' : ''}${whole}${fraction === '' ? '' : `.${fraction}`}`);
}
