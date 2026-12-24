import { decimal } from './decimal.ts';
import { roundToKopecks } from './rounding.ts';

const KOPECK_DECIMAL_PLACES = 2;

/** Takes and returns plain data, because the numbers come from a file. Throws if the input does not fit. */
export type Calculation = (input: unknown) => unknown;

function readText(input: unknown, name: string): string {
  const value: unknown = typeof input === 'object' && input !== null ? Reflect.get(input, name) : undefined;
  if (typeof value !== 'string') throw new Error(`Expected a text in "${name}"`);
  return value;
}

/** Calculations that `checks/hidden-cases.ts` can call by name. Every calculation of the product description goes here. */
export const calculations: Readonly<Record<string, Calculation>> = {
  /** `{ "amount": "176.505" }` -> `{ "rounded": "176.51" }`, always with two decimal places. */
  'round-money': (input) => ({
    rounded: roundToKopecks(decimal(readText(input, 'amount'))).toFixed(KOPECK_DECIMAL_PLACES),
  }),
};
