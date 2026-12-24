import { decimal } from './decimal.ts';
import { KOPECK_DECIMAL_PLACES, roundToKopecks } from './rounding.ts';
import { sumOf } from './sums.ts';

/** Takes and returns plain data, because the numbers come from a file. Throws if the input does not fit. */
export type Calculation = (input: unknown) => unknown;

function readValue(input: unknown, name: string): unknown {
  return typeof input === 'object' && input !== null ? Reflect.get(input, name) : undefined;
}

function readText(input: unknown, name: string): string {
  const value = readValue(input, name);
  if (typeof value !== 'string') throw new Error(`Expected a text in "${name}"`);
  return value;
}

function readTexts(input: unknown, name: string): readonly string[] {
  const value = readValue(input, name);
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
    throw new Error(`Expected a list of texts in "${name}"`);
  }
  return value;
}

/** Calculations that `checks/hidden-cases.ts` can call by name. Every calculation of the product description goes here. */
export const calculations: Readonly<Record<string, Calculation>> = {
  /** `{ "amount": "176.505" }` -> `{ "rounded": "176.51" }`, always with two decimal places. */
  'round-money': (input) => ({
    rounded: roundToKopecks(decimal(readText(input, 'amount'))).toFixed(KOPECK_DECIMAL_PLACES),
  }),
  /** Sums of the sale lines: `{ "sums": ["450.5", "-0.07"] }` -> `{ "total": "450.43" }`, exact and without zeros at the end. */
  'shift-total': (input) => ({ total: sumOf(readTexts(input, 'sums').map(decimal)).toString() }),
};
