import { type Decimal, decimal } from './decimal.ts';
import type { TakenIngredient } from './recipes.ts';
import type { MovementKind, StockMovement } from './stock.ts';
import { sumOf } from './sums.ts';

/* What happens in a warehouse, and in which order. */

/** `stocktake` is an opening balance with a price, `stock_count` what somebody has counted later. */
export const DOCUMENT_KINDS = ['goods_receipt', 'stocktake', 'cooking', 'stock_count'] as const satisfies readonly (MovementKind | 'cooking' | 'stock_count')[];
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

/** From a document that brings something in or makes something. */
export type WarehouseEntry = RecordedMovement | RecordedCooking;

/** One line of a stock count: so much there was at that moment, whatever the books say. */
export interface RecordedCount extends PlaceInTime {
  readonly kind: 'stock_count';
  readonly stockItemId: string;
  readonly quantity: Decimal;
}

/** From any document that a person has recorded. */
export type DocumentEntry = WarehouseEntry | RecordedCount;

/** Everything of one dish that one shift has sold at one moment. */
export interface RecordedSale {
  readonly kind: 'sale';
  readonly happenedAt: Date;
  /** With the code of the dish it decides between sales of the same moment. */
  readonly tillShiftId: string;
  readonly dishCode: string;
  /** Every item once. Nothing for a return. */
  readonly ingredients: readonly TakenIngredient[];
}

/** What brings, makes and takes. */
export type LedgerEntry = WarehouseEntry | RecordedSale;

/** Everything that can happen in a warehouse. */
export type HistoryEntry = LedgerEntry | RecordedCount;

/** Sign by sign, as the till has written them: no language has a say in it. */
function compareTexts(one: string, other: string): number {
  if (one === other) return 0;
  return one < other ? -1 : 1;
}

/** At the same moment what people have recorded comes first: the goods were there before they were sold. */
export function compareEntries(one: HistoryEntry, other: HistoryEntry): number {
  const apart = one.happenedAt.getTime() - other.happenedAt.getTime();
  if (apart !== 0) return apart;
  if (one.kind === 'sale') {
    return other.kind === 'sale' ? compareTexts(one.tillShiftId, other.tillShiftId) || compareTexts(one.dishCode, other.dishCode) : 1;
  }
  if (other.kind === 'sale') return -1;
  return one.recordingOrder - other.recordingOrder || one.lineNumber - other.lineNumber;
}

export function itemsOf(entry: HistoryEntry): string[] {
  const ingredients = entry.kind === 'cooking' || entry.kind === 'sale' ? entry.ingredients.map(({ stockItemId }) => stockItemId) : [];
  return entry.kind === 'sale' ? ingredients : [entry.stockItemId, ...ingredients];
}

/** By how much an entry changes the quantity of an item. */
export function changeOf(entry: LedgerEntry, stockItemId: string): Decimal {
  const made = entry.kind !== 'sale' && entry.stockItemId === stockItemId ? entry.quantity : decimal('0');
  if (entry.kind !== 'cooking' && entry.kind !== 'sale') return made;
  const taken = entry.ingredients.filter((ingredient) => ingredient.stockItemId === stockItemId).map(({ quantity }) => quantity);
  return made.minus(sumOf(taken));
}

/** The same warehouse, only with other prices in the lines of one document. Its place among the others stays. */
export function withPrices<Entry extends HistoryEntry>(
  recorded: readonly Entry[],
  recordingOrder: number,
  prices: ReadonlyMap<number, Decimal>,
): Entry[] {
  return recorded.map((entry) => {
    if (!('price' in entry) || entry.recordingOrder !== recordingOrder) return entry;
    const price = prices.get(entry.lineNumber);
    return price ? { ...entry, price } : entry;
  });
}
