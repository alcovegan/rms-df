/**
 * What the stock has to be, counted without the code of the product and without decimal fractions: whole thousandths of
 * a unit, whole kopecks and their products, all of them `bigint`.
 */
const QUANTITY_PLACES = 3;
const PRICE_PLACES = 2;
const COST_PLACES = QUANTITY_PLACES + PRICE_PLACES;

export interface PricedQuantity {
  readonly quantity: string;
  readonly price: string;
}

/** Quantity and cost without zeros at the end. The average price has two decimal places, null for nothing. */
export interface ExactStock {
  readonly quantity: string;
  readonly cost: string;
  readonly averagePrice: string | null;
}

/** `9.5` with three places is 9500n. */
function toUnits(text: string, places: number): bigint {
  const [whole = '', fraction = ''] = text.split('.');
  if (!/^\d+$/.test(whole) || !/^\d*$/.test(fraction) || fraction.length > places) {
    throw new Error(`"${text}" does not fit into ${places} decimal places`);
  }
  return BigInt(whole + fraction.padEnd(places, '0'));
}

function toText(units: bigint, places: number): string {
  const digits = String(units).padStart(places + 1, '0');
  return `${digits.slice(0, -places)}.${digits.slice(-places)}`;
}

function withoutZeros(text: string): string {
  return text.replace(/\.?0+$/, '');
}

/** Cost divided by quantity, in kopecks: exactly half a kopeck goes up. */
function averageOf(cost: bigint, quantity: bigint): string {
  return toText((2n * cost + quantity) / (2n * quantity), PRICE_PLACES);
}

export function exactStock(lines: readonly PricedQuantity[]): ExactStock {
  let quantity = 0n;
  let cost = 0n;
  for (const line of lines) {
    const units = toUnits(line.quantity, QUANTITY_PLACES);
    quantity += units;
    cost += units * toUnits(line.price, PRICE_PLACES);
  }
  return {
    quantity: withoutZeros(toText(quantity, QUANTITY_PLACES)),
    cost: withoutZeros(toText(cost, COST_PLACES)),
    averagePrice: quantity === 0n ? null : averageOf(cost, quantity),
  };
}

/** The same numbers in every run: a failure can be repeated. */
export function createRandom(seed: number): (limit: number) => number {
  let state = seed;
  return (limit) => {
    // The generator of Park and Miller: every product fits into a number exactly.
    state = (state * 48_271) % 2_147_483_647;
    return state % limit;
  };
}

/** A quantity up to 1000 with three decimal places and a price up to 5000 with two. */
export function randomLine(random: (limit: number) => number): PricedQuantity {
  return {
    quantity: toText(BigInt(1 + random(999_999)), QUANTITY_PLACES),
    price: toText(BigInt(random(500_000)), PRICE_PLACES),
  };
}
