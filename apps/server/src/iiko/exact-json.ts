/// <reference lib="es2026.json" />

import { type Decimal, decimal } from '@rms/domain';

const JSON_NUMBER = /^(-?\d+(?:\.\d+)?)(?:[eE]([+-]?\d+))?$/;
/** No sum or quantity of a restaurant needs more. Without a limit `1e999999999` would take all the memory. */
const MAX_EXPONENT = 30;

/** Ten to the power of `exponent` as text: 3 is `1000`, -3 is `0.001`. */
function powerOfTen(exponent: number): string {
  return exponent >= 0 ? `1${'0'.repeat(exponent)}` : `0.${'0'.repeat(-exponent - 1)}1`;
}

/** A number of JSON with its exact value. A number of JavaScript would already have lost it. */
export class JsonNumber {
  /** Undefined if the number is beyond all bounds. */
  readonly value: Decimal | undefined;

  constructor(source: string) {
    const [, digits = '', exponentText = '0'] = JSON_NUMBER.exec(source) ?? [];
    const exponent = Number(exponentText);
    if (digits === '' || Math.abs(exponent) > MAX_EXPONENT) return;
    this.value = decimal(digits).times(powerOfTen(exponent));
  }
}

/** Like `JSON.parse`, but every number becomes a `JsonNumber`. */
export function parseExactJson(text: string): unknown {
  return JSON.parse(text, (_key, value: unknown, { source }) =>
    typeof value === 'number' && source !== undefined ? new JsonNumber(source) : value,
  );
}
