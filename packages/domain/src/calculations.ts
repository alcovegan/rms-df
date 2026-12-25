import { decimal } from './decimal.ts';
import { type TakenIngredient, takeForCooking } from './recipes.ts';
import { KOPECK_DECIMAL_PLACES, roundToKopecks } from './rounding.ts';
import { averagePriceOf, balanceAfter, MOVEMENT_KINDS, type MovementKind, type StockBalance, type StockMovement } from './stock.ts';
import { sumOf } from './sums.ts';
import { calculateStock, type WarehouseEntry } from './warehouse-stock.ts';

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

function readList(input: unknown, name: string): readonly unknown[] {
  const value = readValue(input, name);
  if (!Array.isArray(value)) throw new Error(`Expected a list in "${name}"`);
  return value;
}

function readKind(input: unknown): MovementKind {
  const kind = MOVEMENT_KINDS.find((known) => known === readText(input, 'kind'));
  if (!kind) throw new Error('Unknown "kind"');
  return kind;
}

function readPricedQuantity(input: unknown): Omit<StockMovement, 'kind'> {
  return { quantity: decimal(readText(input, 'quantity')), price: decimal(readText(input, 'price')) };
}

function readMovement(input: unknown): StockMovement {
  return { kind: readKind(input), ...readPricedQuantity(input) };
}

/** The documents stand in the order of happening, so their place in the list is their place in time. */
function readDocument(input: unknown, place: number): WarehouseEntry[] {
  const about = { happenedAt: new Date(0), recordingOrder: place };
  if (readText(input, 'kind') !== 'cooking') {
    const kind = readKind(input);
    return readList(input, 'lines').map((line, index) => ({
      ...about,
      kind,
      lineNumber: index + 1,
      stockItemId: readText(line, 'item'),
      ...readPricedQuantity(line),
    }));
  }
  const quantity = decimal(readText(input, 'quantity'));
  const recipe = readValue(input, 'recipe');
  const output = decimal(readText(recipe, 'output'));
  const ingredients = readList(recipe, 'ingredients').map(
    (one): TakenIngredient => ({ stockItemId: readText(one, 'item'), quantity: decimal(readText(one, 'quantity')) }),
  );
  return [
    {
      ...about,
      kind: 'cooking',
      lineNumber: 1,
      stockItemId: readText(input, 'item'),
      quantity,
      ingredients: takeForCooking({ output, ingredients }, quantity),
    },
  ];
}

function showAveragePrice(balance: StockBalance): string | null {
  return averagePriceOf(balance)?.toFixed(KOPECK_DECIMAL_PLACES) ?? null;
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
    const balance = balanceAfter(readList(input, 'movements').map(readMovement));
    return {
      quantity: balance.quantity.toString(),
      cost: balance.cost.toString(),
      averagePrice: showAveragePrice(balance),
    };
  },
  /**
   * Documents of one warehouse in the order of happening:
   * `{ "documents": [{ "kind": "goods_receipt", "lines": [{ "item": "oil", "quantity": "2", "price": "250" }] },
   *   { "kind": "cooking", "item": "sauce", "quantity": "2", "recipe": { "output": "2", "ingredients": [{ "item": "oil", "quantity": "1.2" }] } }] }`
   * -> `{ "items": { "oil": { "quantity": "0.8", "cost": "200.00", "averagePrice": "250.00" }, "sauce": { … } } }`. The
   * quantity is exact, the money has two decimal places. Throws if there is not enough of something.
   */
  'warehouse-stock': (input) => {
    const balances = calculateStock(readList(input, 'documents').flatMap(readDocument));
    const items = [...balances].map(([item, balance]): [string, object] => [
      item,
      { quantity: balance.quantity.toString(), cost: balance.cost.toFixed(KOPECK_DECIMAL_PLACES), averagePrice: showAveragePrice(balance) },
    ]);
    return { items: Object.fromEntries(items) };
  },
};
