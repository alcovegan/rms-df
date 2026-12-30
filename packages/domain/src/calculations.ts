import { type Decimal, decimal } from './decimal.ts';
import { findShortages, type FoundCount } from './item-shortages.ts';
import { findPriceRise, type ReceiptOfItem } from './price-rises.ts';
import { compareWithOrder, type PricedQuantity } from './purchase-orders.ts';
import { type TakenIngredient, takeForCooking } from './recipes.ts';
import { KOPECK_DECIMAL_PLACES, roundToKopecks } from './rounding.ts';
import { averagePriceOf, balanceAfter, MOVEMENT_KINDS, type MovementKind, type StockBalance, type StockMovement } from './stock.ts';
import { sumOf } from './sums.ts';
import type { HistoryEntry, LedgerEntry, RecordedCount, RecordedSale, WarehouseEntry } from './ledger-entries.ts';
import { type DaySums, figuresOfDay, findCauses, sumUpDays, type TakenItem } from './venue-day.ts';
import { calculateStock, calculateWarehouse, type Calculation as WarehouseCalculation } from './warehouse-stock.ts';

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

/** Null in the file means that nobody knows the number. */
function readKnownNumber(input: unknown, name: string): Decimal | undefined {
  return readValue(input, name) === null ? undefined : decimal(readText(input, name));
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

function readPricedLine(input: unknown): PricedQuantity {
  return { stockItemId: readText(input, 'item'), ...readPricedQuantity(input) };
}

/** Exact numbers as text, without zeros at the end. */
function showNumbers(numbers: Readonly<Record<string, Decimal>>): Record<string, string> {
  return Object.fromEntries(Object.entries(numbers).map(([name, number]) => [name, number.toString()]));
}

/** What a recipe takes for so much. */
function readTaken(input: unknown, quantity: Decimal): TakenIngredient[] {
  const recipe = readValue(input, 'recipe');
  const output = decimal(readText(recipe, 'output'));
  const ingredients = readList(recipe, 'ingredients').map(
    (one): TakenIngredient => ({ stockItemId: readText(one, 'item'), quantity: decimal(readText(one, 'quantity')) }),
  );
  return takeForCooking({ output, ingredients }, quantity);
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
  return [
    {
      ...about,
      kind: 'cooking',
      lineNumber: 1,
      stockItemId: readText(input, 'item'),
      quantity,
      ingredients: readTaken(input, quantity),
    },
  ];
}

/** A return takes nothing: the till does not say that nothing was cooked. */
function readSale(input: unknown, happenedAt: Date): RecordedSale {
  const quantity = decimal(readText(input, 'quantity'));
  const taken = readTaken(input, quantity);
  return { kind: 'sale', happenedAt, tillShiftId: '', dishCode: '', ingredients: quantity.isMoreThan('0') ? taken : [] };
}

function readLedgerEntries(document: unknown, place: number): LedgerEntry[] {
  // Every one at a moment of its own: within one moment sales would come after the documents.
  const happenedAt = new Date(place);
  if (readText(document, 'kind') === 'sale') return [readSale(document, happenedAt)];
  return readDocument(document, place).map((entry) => ({ ...entry, happenedAt }));
}

function readCount(input: unknown, place: number): RecordedCount[] {
  return readList(input, 'lines').map((line, index) => ({
    kind: 'stock_count',
    happenedAt: new Date(place),
    recordingOrder: place,
    lineNumber: index + 1,
    stockItemId: readText(line, 'item'),
    quantity: decimal(readText(line, 'quantity')),
  }));
}

function isCount(document: unknown): boolean {
  return readText(document, 'kind') === 'stock_count';
}

function readHistory(documents: readonly unknown[]): HistoryEntry[] {
  return documents.flatMap((document, place): HistoryEntry[] => (isCount(document) ? readCount(document, place) : readLedgerEntries(document, place)));
}

/** By the item, one for every count, in the order of the documents. Their places in the list are their places in time. */
function showCounts(documents: readonly unknown[], counts: WarehouseCalculation['counts']): Record<string, object>[] {
  return documents.flatMap((document, place) => {
    if (!isCount(document)) return [];
    const own = [...counts].filter(([{ recordingOrder }]) => recordingOrder === place);
    return [Object.fromEntries(own.map(([{ stockItemId }, { costDifference, ...quantities }]) => [stockItemId, { ...showNumbers(quantities), costDifference: costDifference.toFixed(KOPECK_DECIMAL_PLACES) }]))];
  });
}

/** What `warehouse-sales` and `warehouse-counts` have in common. */
function showWarehouse({ balances, sales, difference }: WarehouseCalculation) {
  return {
    items: showItems(balances),
    sales: [...sales.values()].map(({ total }) => ({ cost: total?.toFixed(KOPECK_DECIMAL_PLACES) ?? null })),
    difference: difference.toFixed(KOPECK_DECIMAL_PLACES),
  };
}

function showItems(balances: ReadonlyMap<string, StockBalance>): Record<string, object> {
  const items = [...balances].map(([item, balance]): [string, object] => [
    item,
    { quantity: balance.quantity.toString(), cost: balance.cost.toFixed(KOPECK_DECIMAL_PLACES), averagePrice: showAveragePrice(balance) },
  ]);
  return Object.fromEntries(items);
}

function showAveragePrice(balance: StockBalance): string | null {
  return averagePriceOf(balance)?.toFixed(KOPECK_DECIMAL_PLACES) ?? null;
}

function readDaySale(input: unknown): DaySums {
  const revenue = decimal(readText(input, 'revenue'));
  const cost = readKnownNumber(input, 'cost');
  return { revenue, cost, revenueWithoutCost: cost ? decimal('0') : revenue };
}

function readTakenItem(input: unknown): TakenItem {
  const earlierPrice = readKnownNumber(input, 'earlierPrice');
  return {
    stockItemId: readText(input, 'item'),
    quantity: decimal(readText(input, 'quantity')),
    cost: decimal(readText(input, 'cost')),
    earlierPrice: earlierPrice && { cost: earlierPrice, quantity: decimal('1') },
  };
}

function readIsReviewed(input: unknown): boolean {
  const isReviewed = readValue(input, 'isReviewed');
  if (typeof isReviewed !== 'boolean') throw new Error('Expected true or false in "isReviewed"');
  return isReviewed;
}

function readFoundCount(input: unknown): FoundCount {
  const at = new Date(readText(input, 'at'));
  if (Number.isNaN(at.getTime())) throw new Error('Expected a moment in "at"');
  return { at, quantityDifference: decimal(readText(input, 'quantityDifference')), costDifference: decimal(readText(input, 'costDifference')), isReviewed: readIsReviewed(input) };
}

function readReceiptOfItem(input: unknown): ReceiptOfItem {
  const quantity = decimal(readText(input, 'quantity'));
  if (!quantity.isMoreThan('0')) throw new Error('Expected a "quantity" above 0');
  return { cost: decimal(readText(input, 'cost')), quantity, isReviewed: readIsReviewed(input) };
}

/** Nobody has looked at these documents before. */
const CHECKED = { refusesShortages: true } as const;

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
  'warehouse-stock': (input) => ({ items: showItems(calculateStock(readList(input, 'documents').flatMap(readDocument), CHECKED)) }),
  /**
   * Like `warehouse-stock` with one more kind of document:
   * `{ "kind": "sale", "quantity": "10", "recipe": { "output": "1", "ingredients": [{ "item": "chicken", "quantity": "0.15" }] } }`
   * -> `{ "items": { … }, "sales": [{ "cost": "619.66" }, { "cost": null }], "difference": "0.00" }`. A sale takes more than
   * there is at the last average price, and then quantity and cost are below zero. The cost is null if nobody has counted
   * an ingredient yet. `difference`: what came into a minus was worth so much more than the minus. Throws if there is not
   * enough for a cooking, unless only sales have taken it away.
   */
  'warehouse-sales': (input) => showWarehouse(calculateWarehouse(readList(input, 'documents').flatMap(readLedgerEntries), CHECKED)),
  /**
   * Like `warehouse-sales` with one more kind of document: `{ "kind": "stock_count", "lines": [{ "item": "chicken", "quantity": "3.2" }] }`
   * -> `{ "items": { … }, "sales": [ … ], "difference": "0.00", "counts": [{ "chicken": { "bookQuantity": "4", "quantityDifference": "-0.8",
   * "costDifference": "-282.48" } }] }`. Afterwards there is exactly what was counted, at the same average price. Below zero
   * something is missing. Throws if no document has touched a counted item yet, and if a cooking has not enough, unless only
   * sales and counts have taken it away.
   */
  'warehouse-counts': (input) => {
    const documents = readList(input, 'documents');
    const calculated = calculateWarehouse(readHistory(documents), CHECKED);
    return { ...showWarehouse(calculated), counts: showCounts(documents, calculated.counts) };
  },
  /**
   * An order against everything that has come for it, in the order in which it came:
   * `{ "ordered": [{ "item": "chicken", "quantity": "10", "price": "350" }], "received": [{ "item": "chicken", "quantity": "9.5", "price": "360" }] }`
   * -> `{ "items": { "chicken": { "received": "9.5", "quantityDifference": "-0.5", "prices": [{ "price": "360", "quantity": "9.5",
   * "priceDifference": "10" }], "overpaid": "95" } }, "notOrdered": {}, "overpaid": "95" }`. Everything is exact. What was not
   * ordered has no differences: `{ "garlic": { "received", "prices": [{ "price", "quantity" }] } }`. Throws if an item is ordered
   * twice.
   */
  'order-comparison': (input) => {
    const { items, notOrdered, overpaid } = compareWithOrder(readList(input, 'ordered').map(readPricedLine), readList(input, 'received').map(readPricedLine));
    return {
      items: Object.fromEntries(
        [...items].map(([item, { received, quantityDifference, prices, overpaid: ofItem }]) => [
          item,
          {
            ...showNumbers({ received, quantityDifference, overpaid: ofItem }),
            prices: prices.map(({ price, quantity, priceDifference }) => showNumbers({ price, quantity, priceDifference })),
          },
        ]),
      ),
      notOrdered: Object.fromEntries(
        [...notOrdered].map(([item, { received, prices }]) => [
          item,
          { received: received.toString(), prices: prices.map(({ price, quantity }) => showNumbers({ price, quantity })) },
        ]),
      ),
      overpaid: overpaid.toString(),
    };
  },
  /**
   * What a venue has sold on one day against its food cost target:
   * `{ "target": "13", "sales": [{ "revenue": "4500", "cost": "619.6551724138" }], "items": [{ "item": "chicken", "quantity": "1.5",
   * "cost": "529.6551724138", "earlierPrice": "340" }] }` -> `{ "revenue": "4500.00", "cost": "619.66", "revenueWithoutCost": "0.00",
   * "foodCost": "13.8", "deviation": "0.8", "overspend": "34.66", "causes": [{ "item": "chicken", "contribution": "19.66" }] }`.
   * `target`, `cost` and `earlierPrice` may be null: not known. Money has two decimal places, percentages have one at most.
   * `items` are what the sales with a known cost have taken, `causes` those that explain at least a fifth of the overspend by
   * having become dearer, the largest first.
   */
  'venue-day': (input) => {
    const { revenue, cost, revenueWithoutCost, foodCost, deviation, overspend } = figuresOfDay(
      sumUpDays(readList(input, 'sales').map(readDaySale)),
      readKnownNumber(input, 'target'),
    );
    const showMoney = (amount: Decimal | undefined): string | null => amount?.toFixed(KOPECK_DECIMAL_PLACES) ?? null;
    return {
      revenue: showMoney(revenue),
      cost: showMoney(cost),
      revenueWithoutCost: showMoney(revenueWithoutCost),
      foodCost: foodCost?.toString() ?? null,
      deviation: deviation?.toString() ?? null,
      overspend: showMoney(overspend),
      causes: findCauses(overspend, readList(input, 'items').map(readTakenItem)).map(({ stockItemId, contribution }) => ({ item: stockItemId, contribution: showMoney(contribution) })),
    };
  },
  /**
   * What the counts of one item in one warehouse say about what is missing, in the order of happening:
   * `{ "counts": [{ "at": "2026-12-26T18:00:00Z", "quantityDifference": "28", "costDifference": "9886.8965517241", "isReviewed": false },
   * { "at": "2026-12-26T18:06:00Z", "quantityDifference": "-28.8", "costDifference": "-10169.3793103448", "isReviewed": false }] }`
   * -> `{ "shortages": [{ "first": 0, "last": 1, "quantity": "0.8", "cost": "282.48", "previousSurplus": null,
   * "nextSurplus": null }] }`. Counts of at most
   * twelve hours are one, a reviewed one is in none. `first` and `last` are their places in the list. The quantities are exact, the
   * money has two decimal places. `previousSurplus` and `nextSurplus`: how much was too much in the counts
   * right before and right after.
   */
  'item-shortages': (input) => ({
    shortages: findShortages(readList(input, 'counts').map(readFoundCount)).map(({ first, last, quantity, cost, previousSurplus, nextSurplus }) => ({
      first,
      last,
      quantity: quantity.toString(),
      cost: cost.toFixed(KOPECK_DECIMAL_PLACES),
      previousSurplus: previousSurplus?.toString() ?? null,
      nextSurplus: nextSurplus?.quantity.toString() ?? null,
    })),
  }),
  /**
   * Whether one item has become dearer in one warehouse. Its receipts in the order of happening, the money and not the price: that
   * need not end. `isReviewed`: somebody has reviewed a rise that ended with this receipt.
   * `{ "receipts": [{ "cost": "3400", "quantity": "10", "isReviewed": false }, { "cost": "14668", "quantity": "38", "isReviewed": false }] }`
   * -> `{ "rise": { "first": 1, "earlierPrice": "340.00", "price": "386.00", "percent": "13.5", "extraCost": "1748.00" } }`, or null
   * if nothing is open. A rise begins with a receipt more than 10 % dearer than the one before it (`first`, its place in the list) and is open as long as
   * the last one is more than 10 % above that earlier price. `extraCost`: by how much all receipts since then were dearer.
   */
  'price-rises': (input) => {
    const rise = findPriceRise(readList(input, 'receipts').map(readReceiptOfItem));
    if (!rise) return { rise: null };
    const { first, earlierPrice, price, percent, extraCost } = rise;
    const showMoney = (amount: Decimal): string => amount.toFixed(KOPECK_DECIMAL_PLACES);
    return { rise: { first, earlierPrice: showMoney(earlierPrice), price: showMoney(price), percent: percent.toString(), extraCost: showMoney(extraCost) } };
  },
};
