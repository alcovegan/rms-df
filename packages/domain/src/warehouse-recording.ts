import { type Decimal, decimal } from './decimal.ts';
import { changeOf, compareEntries, type DocumentEntry, type HistoryEntry, itemsOf, type RecordedCount } from './ledger-entries.ts';
import { leastOf, type StockBalance } from './stock.ts';
import { sumOf } from './sums.ts';
import { type Calculation, type CalculationOptions, refuseOlder, replay, type WarehouseState } from './warehouse-stock.ts';

export type MovementRefusal =
  /** An opening balance of an item that has movements already. */
  | 'not_first_stocktake'
  /** Something that happened before the opening balance: it has been counted there. */
  | 'before_first_stocktake'
  /** Something would have to be taken that is not there, at that moment or later. */
  | 'not_enough'
  /** Something was counted that no document had touched at that moment. */
  | 'no_opening_balance';

export interface Shortage {
  readonly stockItemId: string;
  readonly needed: Decimal;
  /** The most that could be taken at that moment. */
  readonly available: Decimal;
}

/**
 * Whether a document has touched every item before it was counted: what nobody has brought in or opened has no price. The
 * counts are the lines of one document.
 */
function hasOpeningBalances(counts: readonly RecordedCount[], documents: readonly DocumentEntry[], start: WarehouseState | undefined): boolean {
  const [first] = counts;
  const earlier = documents.filter((entry) => first && compareEntries(entry, first) < 0);
  const touched = new Set([...(start?.balances.keys() ?? []), ...earlier.flatMap(itemsOf)]);
  return counts.every(({ stockItemId }) => touched.has(stockItemId));
}

/**
 * Only documents of people have a say here. An opening balance from before the state cannot be in the way: nothing new is
 * older than the state.
 */
function findWrongOrder(
  recorded: readonly HistoryEntry[],
  next: readonly DocumentEntry[],
  start: WarehouseState | undefined,
): MovementRefusal | undefined {
  const documents = recorded.filter((entry) => entry.kind !== 'sale');
  const counts = next.filter((entry) => entry.kind === 'stock_count');
  // Whether there is too much or too little of it is no question: a count says what is there.
  if (counts.length > 0) return hasOpeningBalances(counts, documents, start) ? undefined : 'no_opening_balance';
  const known = new Set([...(start?.balances.keys() ?? []), ...documents.flatMap(itemsOf)]);
  const openings = new Map(documents.filter(({ kind }) => kind === 'stocktake').map((entry) => [entry.stockItemId, entry.happenedAt]));
  for (const entry of next) {
    for (const item of itemsOf(entry)) {
      if (entry.kind === 'stocktake') {
        if (known.has(item)) return 'not_first_stocktake';
        continue;
      }
      const opening = openings.get(item);
      if (opening && entry.happenedAt < opening) return 'before_first_stocktake';
    }
  }
  return undefined;
}

/**
 * The smallest quantity from right before the new entry up to the next count of the item: what is taken now is lacking at
 * every later moment too, but what is there after a count does not depend on what was there before it. Never less than
 * nothing, also if more was sold than there was.
 */
function availableFor(
  next: DocumentEntry,
  inOrder: readonly HistoryEntry[],
  stockItemId: string,
  start: WarehouseState | undefined,
): Decimal {
  const zero = decimal('0');
  /** Undefined until the first document of the item: until then sales take nothing. */
  let quantity = start?.balances.get(stockItemId)?.quantity;
  let least: Decimal | undefined;
  for (const entry of inOrder) {
    if (least === undefined && compareEntries(entry, next) > 0) least = quantity ?? zero;
    if (entry.kind === 'sale' && quantity === undefined) continue;
    if (!itemsOf(entry).includes(stockItemId)) continue;
    if (entry.kind === 'stock_count') {
      if (least !== undefined) break;
      ({ quantity } = entry);
      continue;
    }
    quantity = (quantity ?? zero).plus(changeOf(entry, stockItemId));
    if (least !== undefined) least = leastOf(least, quantity);
  }
  const available = least ?? quantity ?? zero;
  return available.isMoreThan(zero) ? available : zero;
}

function findShortages(
  recorded: readonly HistoryEntry[],
  next: readonly DocumentEntry[],
  start: WarehouseState | undefined,
): Shortage[] {
  const cookings = next.filter((entry) => entry.kind === 'cooking');
  if (cookings.length === 0) return [];
  const inOrder = recorded.toSorted(compareEntries);
  return cookings.flatMap((cooking) =>
    cooking.ingredients
      .map(({ stockItemId, quantity }) => ({ stockItemId, needed: quantity, available: availableFor(cooking, inOrder, stockItemId, start) }))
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
      readonly states: Calculation['states'];
      /** What was sold since costs something else now. */
      readonly sales: Calculation['sales'];
      /** Of this document, if it is a count, and of all the counts after it: they compare with other books now. */
      readonly counts: Calculation['counts'];
      /** The money of the cookings in the document. */
      readonly cost: Decimal;
    };

/** What becomes of the warehouse if a document is recorded after everything else there. */
export function recordMovements(
  recorded: readonly HistoryEntry[],
  next: readonly DocumentEntry[],
  options: CalculationOptions = {},
): RecordingResult {
  refuseOlder(next, options.start);
  const refusal = findWrongOrder(recorded, next, options.start);
  if (refusal !== undefined) return { refusal };
  const shortages = findShortages(recorded, next, options.start);
  if (shortages.length > 0) return { refusal: 'not_enough', shortages };

  const { balances: warehouse, states, sales, counts, costs } = replay([...recorded, ...next], options);
  const items = new Set(next.flatMap(itemsOf));
  return {
    balances: new Map([...warehouse].filter(([item]) => items.has(item))),
    warehouse,
    states,
    sales,
    counts,
    cost: sumOf(next.flatMap((entry) => (entry.kind === 'cooking' ? (costs.get(entry) ?? []) : []))),
  };
}
