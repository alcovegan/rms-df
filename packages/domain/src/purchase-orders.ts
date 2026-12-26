import type { Decimal } from './decimal.ts';
import { sumOf } from './sums.ts';

/** So much of an item at such a price for a unit: ordered at the agreed one or received at the real one. */
export interface PricedQuantity {
  readonly stockItemId: string;
  readonly quantity: Decimal;
  readonly price: Decimal;
}

type PricePart = Pick<PricedQuantity, 'price' | 'quantity'>;

export interface ComparedPrice extends PricePart {
  /** For a unit. Above 0: dearer than agreed. */
  readonly priceDifference: Decimal;
}

export interface ComparedItem {
  readonly received: Decimal;
  /** Below 0: less has come than was ordered. */
  readonly quantityDifference: Decimal;
  /** In the order in which they first came. */
  readonly prices: readonly ComparedPrice[];
  /** How much more was paid than at the agreed price. Below 0: less. */
  readonly overpaid: Decimal;
}

export interface NotOrderedItem {
  readonly received: Decimal;
  readonly prices: readonly PricePart[];
}

/** By the item. Ordered items stand in the order of the order, the others in the order in which they first came. */
export interface OrderComparison {
  readonly items: ReadonlyMap<string, ComparedItem>;
  readonly notOrdered: ReadonlyMap<string, NotOrderedItem>;
  /** Of the ordered items: nobody has agreed on a price for the others. */
  readonly overpaid: Decimal;
}

function joinEqualPrices(lines: readonly PricedQuantity[]): PricePart[] {
  const byPrice = Map.groupBy(lines, ({ price }) => price.toString());
  return [...byPrice.values()].flatMap((own) => {
    const [first] = own;
    return first ? [{ price: first.price, quantity: sumOf(own.map(({ quantity }) => quantity)) }] : [];
  });
}

function compareItem(ordered: PricedQuantity, lines: readonly PricedQuantity[]): ComparedItem {
  const received = sumOf(lines.map(({ quantity }) => quantity));
  const prices = joinEqualPrices(lines).map((part) => ({ ...part, priceDifference: part.price.minus(ordered.price) }));
  return {
    received,
    quantityDifference: received.minus(ordered.quantity),
    prices,
    overpaid: sumOf(prices.map(({ priceDifference, quantity }) => priceDifference.times(quantity))),
  };
}

/** What has come against what was ordered and agreed. `received`: the lines of all receipts in the order in which the goods came. */
export function compareWithOrder(ordered: readonly PricedQuantity[], received: readonly PricedQuantity[]): OrderComparison {
  const byItem = Map.groupBy(received, ({ stockItemId }) => stockItemId);
  const items = new Map<string, ComparedItem>();
  for (const line of ordered) {
    if (items.has(line.stockItemId)) throw new Error(`The item ${line.stockItemId} is ordered twice`);
    items.set(line.stockItemId, compareItem(line, byItem.get(line.stockItemId) ?? []));
  }
  const others = [...byItem].filter(([stockItemId]) => !items.has(stockItemId));
  return {
    items,
    notOrdered: new Map(
      others.map(([stockItemId, lines]) => [stockItemId, { received: sumOf(lines.map(({ quantity }) => quantity)), prices: joinEqualPrices(lines) }]),
    ),
    overpaid: sumOf([...items.values()].map(({ overpaid }) => overpaid)),
  };
}
