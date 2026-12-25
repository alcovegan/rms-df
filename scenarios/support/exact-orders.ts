import { COST_PLACES, type ExactLine, PRICE_PLACES, QUANTITY_PLACES, toText, toUnits, withoutZeros } from './exact-stock.js';

/**
 * What an order and its receipts differ in, counted without the code of the product: whole thousandths of a unit, whole
 * kopecks and their products, all of them `bigint`. The shape is the one of the calculation `order-comparison`.
 */
export interface ExactDelivered {
  readonly price: string;
  readonly quantity: string;
}
export interface ExactPrice extends ExactDelivered {
  readonly priceDifference: string;
}
export interface ExactItem {
  readonly received: string;
  readonly quantityDifference: string;
  readonly prices: readonly ExactPrice[];
  readonly overpaid: string;
}
export interface ExactNotOrdered {
  readonly received: string;
  readonly prices: readonly ExactDelivered[];
}
export interface ExactComparison {
  readonly items: Readonly<Record<string, ExactItem>>;
  readonly notOrdered: Readonly<Record<string, ExactNotOrdered>>;
  readonly overpaid: string;
}

function inText(units: bigint, places: number): string {
  return withoutZeros(toText(units, places));
}

/** By the price, in the order in which the prices first came. */
function quantitiesByPrice(lines: readonly ExactLine[]): Map<bigint, bigint> {
  const quantities = new Map<bigint, bigint>();
  for (const line of lines) {
    const price = toUnits(line.price, PRICE_PLACES);
    quantities.set(price, (quantities.get(price) ?? 0n) + toUnits(line.quantity, QUANTITY_PLACES));
  }
  return quantities;
}

function sum(amounts: Iterable<bigint>): bigint {
  return [...amounts].reduce((total, amount) => total + amount, 0n);
}

/** The lines of all receipts have to stand in the order in which the goods came. */
export function compareExactly(ordered: readonly ExactLine[], received: readonly ExactLine[]): ExactComparison {
  const isOrdered = new Set(ordered.map(({ item }) => item));
  if (isOrdered.size !== ordered.length) throw new Error('An item is ordered twice');
  const linesOf = (item: string) => quantitiesByPrice(received.filter((line) => line.item === item));
  let overpaid = 0n;
  const items = ordered.map(({ item, quantity, price }): [string, ExactItem] => {
    const [came, agreed] = [linesOf(item), toUnits(price, PRICE_PLACES)];
    const total = sum(came.values());
    const more = sum([...came].map(([paid, amount]) => (paid - agreed) * amount));
    overpaid += more;
    return [
      item,
      {
        received: inText(total, QUANTITY_PLACES),
        quantityDifference: inText(total - toUnits(quantity, QUANTITY_PLACES), QUANTITY_PLACES),
        prices: [...came].map(([paid, amount]) => ({
          price: inText(paid, PRICE_PLACES),
          quantity: inText(amount, QUANTITY_PLACES),
          priceDifference: inText(paid - agreed, PRICE_PLACES),
        })),
        overpaid: inText(more, COST_PLACES),
      },
    ];
  });
  const others = [...new Set(received.map(({ item }) => item))].filter((item) => !isOrdered.has(item));
  const notOrdered = others.map((item): [string, ExactNotOrdered] => {
    const came = linesOf(item);
    const prices = [...came].map(([paid, amount]) => ({ price: inText(paid, PRICE_PLACES), quantity: inText(amount, QUANTITY_PLACES) }));
    return [item, { received: inText(sum(came.values()), QUANTITY_PLACES), prices }];
  });
  return { items: Object.fromEntries(items), notOrdered: Object.fromEntries(notOrdered), overpaid: inText(overpaid, COST_PLACES) };
}
