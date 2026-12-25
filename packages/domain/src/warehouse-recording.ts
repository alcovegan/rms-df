import { type Decimal, decimal } from './decimal.ts';
import { changeOf, compareEntries, itemsOf, type LedgerEntry, type WarehouseEntry } from './ledger-entries.ts';
import { leastOf, type StockBalance } from './stock.ts';
import { sumOf } from './sums.ts';
import { type Calculation, type CalculationOptions, refuseOlder, replay, type WarehouseState } from './warehouse-stock.ts';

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

/**
 * Only documents of people have a say here. An opening balance from before the state cannot be in the way: nothing new is
 * older than the state.
 */
function findWrongOrder(
  recorded: readonly LedgerEntry[],
  next: readonly WarehouseEntry[],
  start: WarehouseState | undefined,
): MovementRefusal | undefined {
  const documents = recorded.filter((entry) => entry.kind !== 'sale');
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
 * The smallest quantity from right before the new entry on: what is taken now is lacking at every later moment too. Never
 * less than nothing, also if more was sold than there was.
 */
function availableFor(
  next: WarehouseEntry,
  inOrder: readonly LedgerEntry[],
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
    quantity = (quantity ?? zero).plus(changeOf(entry, stockItemId));
    if (least !== undefined) least = leastOf(least, quantity);
  }
  const available = least ?? quantity ?? zero;
  return available.isMoreThan(zero) ? available : zero;
}

function findShortages(
  recorded: readonly LedgerEntry[],
  next: readonly WarehouseEntry[],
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
      /** The money of the cookings in the document. */
      readonly cost: Decimal;
    };

/** What becomes of the warehouse if a document is recorded after everything else there. */
export function recordMovements(
  recorded: readonly LedgerEntry[],
  next: readonly WarehouseEntry[],
  options: CalculationOptions = {},
): RecordingResult {
  refuseOlder(next, options.start);
  const refusal = findWrongOrder(recorded, next, options.start);
  if (refusal !== undefined) return { refusal };
  const shortages = findShortages(recorded, next, options.start);
  if (shortages.length > 0) return { refusal: 'not_enough', shortages };

  const { balances: warehouse, states, sales, costs } = replay([...recorded, ...next], options);
  const items = new Set(next.flatMap(itemsOf));
  return {
    balances: new Map([...warehouse].filter(([item]) => items.has(item))),
    warehouse,
    states,
    sales,
    cost: sumOf(next.flatMap((entry) => (entry.kind === 'cooking' ? (costs.get(entry) ?? []) : []))),
  };
}
