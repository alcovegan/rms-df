import { averagePriceOf, decimal, roundToKopecks, type StockBalance } from '@rms/domain';

import type { StoredBalance, Unit } from '../database/schema.ts';

const KOPECK_DECIMAL_PLACES = 2;

export interface NamedItem {
  readonly id: string;
  readonly name: string;
  readonly unit: Unit;
}

/** An item of the stock as people see it. Exact numbers as text, only the average price is rounded. */
export interface StockRow extends StoredBalance {
  readonly name: string;
  readonly unit: Unit;
  /** For a unit, two decimal places. Null if there is nothing. */
  readonly averagePrice: string | null;
}

function balanceOf({ quantity, cost }: StoredBalance): StockBalance {
  return { quantity: decimal(quantity), cost: decimal(cost) };
}

export function toStoredBalances(balances: ReadonlyMap<string, StockBalance>): StoredBalance[] {
  return [...balances].map(([stockItemId, { quantity, cost }]) => ({
    stockItemId,
    quantity: quantity.toString(),
    cost: cost.toString(),
  }));
}

export function describeBalance({ id, name, unit }: NamedItem, stored: StoredBalance): StockRow {
  const balance = balanceOf(stored);
  const averagePrice = averagePriceOf(balance);
  return {
    stockItemId: id,
    name,
    unit,
    quantity: balance.quantity.toString(),
    cost: balance.cost.toString(),
    averagePrice: averagePrice ? roundToKopecks(averagePrice).toFixed(KOPECK_DECIMAL_PLACES) : null,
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

/** How many items have another balance than the documents say, or have one only on one side. */
export function countDifferences(stored: readonly StoredBalance[], calculated: ReadonlyMap<string, StockBalance>): number {
  const wrong = stored.filter((row) => {
    const right = calculated.get(row.stockItemId);
    const balance = balanceOf(row);
    return balance.quantity.toString() !== right?.quantity.toString() || balance.cost.toString() !== right.cost.toString();
  });
  const known = new Set(stored.map(({ stockItemId }) => stockItemId));
  const lost = [...calculated.keys()].filter((stockItemId) => !known.has(stockItemId));
  return wrong.length + lost.length;
}
