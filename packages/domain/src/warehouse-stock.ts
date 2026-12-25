import { type Decimal, decimal } from './decimal.ts';
import type { TakenIngredient } from './recipes.ts';
import { addMovement, type MovementKind, NOTHING, type StockBalance, type StockMovement } from './stock.ts';
import { sumOf } from './sums.ts';

/*
 * Everything that has happened in one warehouse, and what is there because of it. The balances follow from the documents
 * alone (docs/adr/0005), so there is one way to get them: all documents in the order of happening.
 */

/** The money that leaves with an ingredient has so many decimal places. Everything else follows exactly. */
const MONEY_DECIMAL_PLACES = 10;

export const DOCUMENT_KINDS = ['goods_receipt', 'stocktake', 'cooking'] as const satisfies readonly (MovementKind | 'cooking')[];
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

interface PlaceInTime {
  readonly happenedAt: Date;
  /** Grows with every recorded document. */
  readonly recordingOrder: number;
  readonly lineNumber: number;
}

/** One line of a receipt or a stocktake together with its place among all the others. */
export interface RecordedMovement extends StockMovement, PlaceInTime {
  readonly stockItemId: string;
}

/** The kitchen has made a preparation out of ingredients. */
export interface RecordedCooking extends PlaceInTime {
  readonly kind: 'cooking';
  /** The preparation, and how much of it has come out. */
  readonly stockItemId: string;
  readonly quantity: Decimal;
  /** Every item once. */
  readonly ingredients: readonly TakenIngredient[];
}

export type WarehouseEntry = RecordedMovement | RecordedCooking;

function compareEntries(one: WarehouseEntry, other: WarehouseEntry): number {
  return (
    one.happenedAt.getTime() - other.happenedAt.getTime() ||
    one.recordingOrder - other.recordingOrder ||
    one.lineNumber - other.lineNumber
  );
}

function isLessThanZero(number: Decimal): boolean {
  return decimal('0').isMoreThan(number);
}

/** The average price of the moment is never rounded by itself: whoever takes everything takes the whole cost. */
function costOfTaken({ quantity, cost }: StockBalance, taken: Decimal): Decimal {
  if (!taken.isMoreThan('0')) return decimal('0');
  return cost.timesFraction(taken, quantity, MONEY_DECIMAL_PLACES, 'half_away_from_zero');
}

/** Takes all ingredients and then adds the preparation with exactly their money. Tells how much that is. */
function cook(balances: Map<string, StockBalance>, { stockItemId, quantity: made, ingredients }: RecordedCooking): Decimal {
  if (isLessThanZero(made)) throw new Error('A cooking cannot make less than zero');
  const costs = ingredients.map((ingredient) => {
    const balance = balances.get(ingredient.stockItemId) ?? NOTHING;
    if (isLessThanZero(ingredient.quantity)) throw new Error('A cooking cannot take less than zero');
    if (ingredient.quantity.isMoreThan(balance.quantity)) throw new Error('There is not enough of an ingredient');
    const cost = costOfTaken(balance, ingredient.quantity);
    balances.set(ingredient.stockItemId, { quantity: balance.quantity.minus(ingredient.quantity), cost: balance.cost.minus(cost) });
    return cost;
  });
  const total = sumOf(costs);
  const before = balances.get(stockItemId) ?? NOTHING;
  balances.set(stockItemId, { quantity: before.quantity.plus(made), cost: before.cost.plus(total) });
  return total;
}

interface Replay {
  readonly balances: Map<string, StockBalance>;
  /** The money of every cooking. */
  readonly costs: ReadonlyMap<WarehouseEntry, Decimal>;
}

/** Throws if something is taken that is not there: such a document is never recorded. */
function replay(entries: readonly WarehouseEntry[]): Replay {
  const balances = new Map<string, StockBalance>();
  const costs = new Map<WarehouseEntry, Decimal>();
  for (const entry of entries.toSorted(compareEntries)) {
    if (entry.kind === 'cooking') costs.set(entry, cook(balances, entry));
    else balances.set(entry.stockItemId, addMovement(balances.get(entry.stockItemId), entry));
  }
  return { balances, costs };
}

/** Balances of all items of one warehouse. The entries may come in any order. */
export function calculateStock(entries: readonly WarehouseEntry[]): Map<string, StockBalance> {
  return replay(entries).balances;
}

function itemsOf(entry: WarehouseEntry): string[] {
  return entry.kind === 'cooking' ? [entry.stockItemId, ...entry.ingredients.map(({ stockItemId }) => stockItemId)] : [entry.stockItemId];
}

export type MovementRefusal =
  /** An opening balance of an item that has movements already. */
  | 'not_first_stocktake'
  /** Something that happened before the opening balance: it has been counted there. */
  | 'before_first_stocktake'
  /** Something would have to be taken that is not there, at that moment or later. */
  | 'not_enough';

export interface Shortage {
  readonly stockItemId: string;
  readonly needed: Decimal;
  /** The most that could be taken at that moment. */
  readonly available: Decimal;
}

function findWrongOrder(recorded: readonly WarehouseEntry[], next: readonly WarehouseEntry[]): MovementRefusal | undefined {
  for (const entry of next) {
    for (const item of itemsOf(entry)) {
      const earlier = recorded.filter((one) => itemsOf(one).includes(item));
      if (entry.kind === 'stocktake') {
        if (earlier.length > 0) return 'not_first_stocktake';
        continue;
      }
      const opening = earlier.find(({ kind }) => kind === 'stocktake');
      if (opening && entry.happenedAt < opening.happenedAt) return 'before_first_stocktake';
    }
  }
  return undefined;
}

/** By how much an entry changes the quantity of an item. */
function changeOf(entry: WarehouseEntry, stockItemId: string): Decimal {
  const made = entry.stockItemId === stockItemId ? entry.quantity : decimal('0');
  if (entry.kind !== 'cooking') return made;
  const taken = entry.ingredients.filter((ingredient) => ingredient.stockItemId === stockItemId).map(({ quantity }) => quantity);
  return made.minus(sumOf(taken));
}

/** The smallest quantity from right before the new entry on: what is taken now is lacking at every later moment too. */
function availableFor(next: WarehouseEntry, inOrder: readonly WarehouseEntry[], stockItemId: string): Decimal {
  let quantity = decimal('0');
  let least: Decimal | undefined;
  for (const entry of inOrder) {
    if (least === undefined && compareEntries(entry, next) > 0) least = quantity;
    quantity = quantity.plus(changeOf(entry, stockItemId));
    if (least?.isMoreThan(quantity)) least = quantity;
  }
  return least ?? quantity;
}

function findShortages(recorded: readonly WarehouseEntry[], next: readonly WarehouseEntry[]): Shortage[] {
  const cookings = next.filter((entry) => entry.kind === 'cooking');
  if (cookings.length === 0) return [];
  const inOrder = recorded.toSorted(compareEntries);
  return cookings.flatMap((cooking) =>
    cooking.ingredients
      .map(({ stockItemId, quantity }) => ({ stockItemId, needed: quantity, available: availableFor(cooking, inOrder, stockItemId) }))
      .filter(({ needed, available }) => needed.isMoreThan(available)),
  );
}

export type RecordingResult =
  | { readonly refusal: MovementRefusal; readonly shortages?: readonly Shortage[]; readonly balances?: undefined }
  | {
      readonly refusal?: undefined;
      readonly shortages?: undefined;
      /** Of the items of the document. */
      readonly balances: Map<string, StockBalance>;
      /** Of everything in the warehouse: a late document also changes what was made since. */
      readonly warehouse: Map<string, StockBalance>;
      /** The money of the cookings in the document. */
      readonly cost: Decimal;
    };

/** What becomes of the warehouse if a document is recorded after everything else there. */
export function recordMovements(recorded: readonly WarehouseEntry[], next: readonly WarehouseEntry[]): RecordingResult {
  const refusal = findWrongOrder(recorded, next);
  if (refusal !== undefined) return { refusal };
  const shortages = findShortages(recorded, next);
  if (shortages.length > 0) return { refusal: 'not_enough', shortages };

  const { balances: warehouse, costs } = replay([...recorded, ...next]);
  const items = new Set(next.flatMap(itemsOf));
  return {
    balances: new Map([...warehouse].filter(([item]) => items.has(item))),
    warehouse,
    cost: sumOf(next.flatMap((entry) => costs.get(entry) ?? [])),
  };
}

/** The same warehouse, only with other prices in the lines of one document. Its place among the others stays. */
export function withPrices(
  recorded: readonly WarehouseEntry[],
  recordingOrder: number,
  prices: ReadonlyMap<number, Decimal>,
): WarehouseEntry[] {
  return recorded.map((entry) => {
    const price = entry.recordingOrder === recordingOrder ? prices.get(entry.lineNumber) : undefined;
    return entry.kind === 'cooking' || price === undefined ? entry : { ...entry, price };
  });
}
