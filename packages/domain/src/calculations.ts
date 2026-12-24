import { decimal } from './decimal.ts';
import { KOPECK_DECIMAL_PLACES, roundToKopecks } from './rounding.ts';
import { averagePriceOf, balanceAfter, MOVEMENT_KINDS, type StockMovement } from './stock.ts';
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

function readMovement(input: unknown): StockMovement {
  const kind = MOVEMENT_KINDS.find((known) => known === readText(input, 'kind'));
  if (!kind) throw new Error('Unknown "kind" of a movement');
  return { kind, quantity: decimal(readText(input, 'quantity')), price: decimal(readText(input, 'price')) };
}

function readMovements(input: unknown, name: string): StockMovement[] {
  const value = readValue(input, name);
  if (!Array.isArray(value)) throw new Error(`Expected a list in "${name}"`);
  return value.map(readMovement);
}

/** Calculations that `checks/hidden-cases.ts` can call by name. Every calculation of the product description goes here. */
export const calculations: Readonly<Record<string, Calculation>> = {
  /** `{ "amount": "176.505" }` -> `{ "rounded": "176.51" }`, always with two decimal places. */
  'round-money': (input) => ({
    rounded: roundToKopecks(decimal(readText(input, 'amount'))).toFixed(KOPECK_DECIMAL_PLACES),
  }),
  /** Sums of the sale lines: `{ "sums": ["450.5", "-0.07"] }` -> `{ "total": "450.43" }`, exact and without zeros at the end. */
  'shift-total': (input) => ({ total: sumOf(readTexts(input, 'sums').map(decimal)).toString() }),
  /**
   * Movements of one item in one warehouse in the order of happening:
   * `{ "movements": [{ "kind": "stocktake", "quantity": "5", "price": "340" }, { "kind": "goods_receipt", "quantity": "9.5", "price": "360" }] }`
   * -> `{ "quantity": "14.5", "cost": "5120", "averagePrice": "353.10" }`. Quantity and cost are exact and without zeros
   * at the end, the average price has two decimal places and is null for quantity 0.
   */
  'stock-balance': (input) => {
    const balance = balanceAfter(readMovements(input, 'movements'));
    return {
      quantity: balance.quantity.toString(),
      cost: balance.cost.toString(),
      averagePrice: averagePriceOf(balance)?.toFixed(KOPECK_DECIMAL_PLACES) ?? null,
    };
  },
};
