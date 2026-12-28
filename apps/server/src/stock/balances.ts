import { averagePriceOf, decimal, KOPECK_DECIMAL_PLACES, roundToKopecks, type StockBalance } from '@rms/domain';

import type { AnsweredBalance, StockItemKind, StoredBalance, Unit } from '../database/schema.ts';

export interface NamedItem {
  readonly id: string;
  readonly name: string;
  readonly unit: Unit;
  /** The database always tells it. */
  readonly kind?: StockItemKind | undefined;
}

/** An item of the stock as people see it. Exact numbers as text, only the average price is rounded. */
export interface StockRow extends StoredBalance {
  readonly name: string;
  readonly unit: Unit;
  readonly kind?: StockItemKind | undefined;
  /** For a unit, two decimal places. Null if there is nothing, the last one if more was sold than there was. */
  readonly averagePrice: string | null;
}

/** What has become of an item after a receipt or an opening balance. */
export interface RecordedRow extends StockRow {
  /** Only after a receipt, see `AnsweredBalance`. */
  readonly countedAfter?: string | null;
}

/** What has become of an item after a correction. */
export interface CorrectedRow extends StockRow {
  readonly averagePriceBefore: string | null;
}

export function balanceOf({ quantity, cost, lastQuantity, lastCost, priceOfNothing }: StoredBalance): StockBalance {
  return {
    quantity: decimal(quantity),
    cost: decimal(cost),
    ...(lastQuantity && lastCost && { lastPrice: { quantity: decimal(lastQuantity), cost: decimal(lastCost) } }),
    ...(priceOfNothing && { priceOfNothing: decimal(priceOfNothing) }),
  };
}

export function toStoredBalances(balances: ReadonlyMap<string, StockBalance>): StoredBalance[] {
  return [...balances].map(([stockItemId, { quantity, cost, lastPrice, priceOfNothing }]) => ({
    stockItemId,
    quantity: quantity.toString(),
    cost: cost.toString(),
    ...(lastPrice && { lastQuantity: lastPrice.quantity.toString(), lastCost: lastPrice.cost.toString() }),
    ...(priceOfNothing && { priceOfNothing: priceOfNothing.toString() }),
  }));
}

function showAveragePrice(balance: StockBalance): string | null {
  const averagePrice = averagePriceOf(balance);
  return averagePrice ? roundToKopecks(averagePrice).toFixed(KOPECK_DECIMAL_PLACES) : null;
}

export function describeBalance({ id, name, unit, kind }: NamedItem, stored: StoredBalance): StockRow {
  const balance = balanceOf(stored);
  return {
    stockItemId: id,
    name,
    unit,
    kind,
    quantity: balance.quantity.toString(),
    cost: balance.cost.toString(),
    averagePrice: showAveragePrice(balance),
  };
}

/** The rows in the order of the items. */
export function describeStock(items: readonly NamedItem[], balances: readonly StoredBalance[]): StockRow[] {
  const byItem = new Map(balances.map((balance) => [balance.stockItemId, balance]));
  return items.flatMap((item) => {
    const balance = byItem.get(item.id);
    return balance ? [describeBalance(item, balance)] : [];
  });
}

/** The rows of `describeStock`, each with the count that has come after the receipt, if the answer knows about it. */
export function describeRecorded(items: readonly NamedItem[], balances: readonly AnsweredBalance[]): RecordedRow[] {
  const counted = new Map(balances.map(({ stockItemId, countedAfter }) => [stockItemId, countedAfter]));
  return describeStock(items, balances).map((row) => {
    const countedAfter = counted.get(row.stockItemId);
    return countedAfter === undefined ? row : { ...row, countedAfter };
  });
}

/** The rows of `describeStock` together with the prices from before the correction. */
export function describeCorrection(items: readonly NamedItem[], balances: readonly AnsweredBalance[]): CorrectedRow[] {
  const before = new Map(balances.map(({ stockItemId, averagePriceBefore = null }) => [stockItemId, averagePriceBefore]));
  return describeStock(items, balances).map((row) => ({ ...row, averagePriceBefore: before.get(row.stockItemId) ?? null }));
}

function digitsOf({ quantity, cost, lastPrice, priceOfNothing }: StockBalance): string {
  return JSON.stringify([quantity, cost, lastPrice?.quantity, lastPrice?.cost, priceOfNothing]);
}

function isSameBalance(one: StockBalance, other: StockBalance | undefined): boolean {
  return other !== undefined && digitsOf(one) === digitsOf(other);
}

export interface BalanceChanges {
  /** The new balances of the items that are new or have changed. */
  readonly changed: readonly StoredBalance[];
  /** Items that no document knows. */
  readonly gone: readonly string[];
}

/** What has to be written, so that the stored balances are the calculated ones. */
export function findChanges(stored: readonly StoredBalance[], calculated: ReadonlyMap<string, StockBalance>): BalanceChanges {
  const before = new Map(stored.map((row) => [row.stockItemId, balanceOf(row)]));
  const changed = [...calculated].filter(([stockItemId, balance]) => !isSameBalance(balance, before.get(stockItemId)));
  return { changed: toStoredBalances(new Map(changed)), gone: [...before.keys()].filter((stockItemId) => !calculated.has(stockItemId)) };
}

/** Everything whose cost a correction has changed, each with its average price from before. */
export function findCorrected(stored: readonly StoredBalance[], calculated: ReadonlyMap<string, StockBalance>): AnsweredBalance[] {
  const before = new Map(stored.map((row) => [row.stockItemId, balanceOf(row)]));
  return toStoredBalances(calculated).flatMap((balance) => {
    const earlier = before.get(balance.stockItemId);
    if (earlier?.cost.toString() === balance.cost) return [];
    return [{ ...balance, averagePriceBefore: earlier ? showAveragePrice(earlier) : null }];
  });
}

/** How many items have another balance than the documents say, or have one only on one side. */
export function countDifferences(stored: readonly StoredBalance[], calculated: ReadonlyMap<string, StockBalance>): number {
  const { changed, gone } = findChanges(stored, calculated);
  return changed.length + gone.length;
}
