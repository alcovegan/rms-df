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

/** How many decimal places a taken quantity and the money for it have: the rest of a division that does not end is gone. */
const LONG_PLACES = 10;
const LONG_UNIT = 10n ** BigInt(LONG_PLACES);

export interface ExactLine extends PricedQuantity {
  readonly item: string;
}
export interface ExactIngredient {
  readonly item: string;
  readonly quantity: string;
}
export interface ExactRecipe {
  /** How much comes out of the ingredients. */
  readonly output: string;
  readonly ingredients: readonly ExactIngredient[];
}
/** A document the way the calculation `warehouse-stock` takes it. */
export type ExactDocument =
  | { readonly kind: 'goods_receipt' | 'stocktake'; readonly lines: readonly ExactLine[] }
  | { readonly kind: 'cooking'; readonly item: string; readonly quantity: string; readonly recipe: ExactRecipe };

export interface ExactCooking {
  readonly cost: string;
  /** In the order of the recipe. */
  readonly taken: readonly ExactIngredient[];
}
export interface ExactWarehouse {
  readonly items: ReadonlyMap<string, ExactStock>;
  /** One for every cooking, in the order of the documents. */
  readonly cookings: readonly ExactCooking[];
}

interface Balance {
  quantity: bigint;
  cost: bigint;
}

/** What a cooking takes of one ingredient. Cut, never rounded up. */
export function exactTaken(quantity: string, made: string, output: string): string {
  return withoutZeros(toText(takenUnits(quantity, made, output), LONG_PLACES));
}

function takenUnits(quantity: string, made: string, output: string): bigint {
  const thousandths = [quantity, made, output].map((text) => toUnits(text, QUANTITY_PLACES));
  const [ofRecipe = 0n, ofCooking = 0n, ofOutput = 1n] = thousandths;
  return (ofRecipe * ofCooking * LONG_UNIT) / (ofOutput * 10n ** BigInt(QUANTITY_PLACES));
}

/** Exactly half goes up, and nothing here is below zero. */
function divideRounded(dividend: bigint, divisor: bigint): bigint {
  return (2n * dividend + divisor) / (2n * divisor);
}

/**
 * A warehouse after its documents in the order of happening. Every number is a whole number of ten thousand millionths,
 * so nothing gets lost on the way. Throws if there is not enough.
 */
export function exactWarehouse(documents: readonly ExactDocument[]): ExactWarehouse {
  const balances = new Map<string, Balance>();
  const cookings: ExactCooking[] = [];
  const balanceOf = (item: string): Balance => {
    const balance = balances.get(item) ?? { quantity: 0n, cost: 0n };
    balances.set(item, balance);
    return balance;
  };
  for (const document of documents) {
    if (document.kind !== 'cooking') {
      for (const line of document.lines) {
        const balance = balanceOf(line.item);
        const units = toUnits(line.quantity, QUANTITY_PLACES);
        balance.quantity += units * 10n ** BigInt(LONG_PLACES - QUANTITY_PLACES);
        balance.cost += units * toUnits(line.price, PRICE_PLACES) * 10n ** BigInt(LONG_PLACES - COST_PLACES);
      }
      continue;
    }
    const { recipe, quantity } = document;
    let cost = 0n;
    const taken = recipe.ingredients.map(({ item, quantity: ofRecipe }) => {
      const balance = balanceOf(item);
      const units = takenUnits(ofRecipe, quantity, recipe.output);
      if (units > balance.quantity) throw new Error(`There is not enough of ${item}`);
      const money = balance.quantity === 0n ? 0n : divideRounded(balance.cost * units, balance.quantity);
      balance.quantity -= units;
      balance.cost -= money;
      cost += money;
      return { item, quantity: withoutZeros(toText(units, LONG_PLACES)) };
    });
    const made = balanceOf(document.item);
    made.quantity += toUnits(quantity, LONG_PLACES);
    made.cost += cost;
    cookings.push({ cost: withoutZeros(toText(cost, LONG_PLACES)), taken });
  }
  const items = [...balances].map(([item, { quantity, cost }]): [string, ExactStock] => [
    item,
    {
      quantity: withoutZeros(toText(quantity, LONG_PLACES)),
      cost: withoutZeros(toText(cost, LONG_PLACES)),
      averagePrice: quantity === 0n ? null : toText(divideRounded(100n * cost, quantity), PRICE_PLACES),
    },
  ]);
  return { items: new Map(items), cookings };
}

/** The sum of exact amounts, for example the cost of a whole warehouse. */
export function exactSum(amounts: readonly string[]): string {
  return withoutZeros(toText(amounts.reduce((sum, amount) => sum + toUnits(amount, LONG_PLACES), 0n), LONG_PLACES));
}

/** Rounded to kopecks and always with them: `5132.5` as `5132.50`. Exactly half a kopeck goes up. */
export function inKopecks(amount: string): string {
  return toText(divideRounded(toUnits(amount, LONG_PLACES), LONG_UNIT / 100n), PRICE_PLACES);
}

/** The smaller one of two exact amounts is the first one. */
export function compareExact(one: string, other: string): number {
  return Number(toUnits(one, LONG_PLACES) - toUnits(other, LONG_PLACES));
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

/** A number from one thousandth up to the limit with three decimal places, one as large as 1000. */
export function randomQuantity(random: (limit: number) => number, limit: number): string {
  return withoutZeros(toText(BigInt(1 + random(limit * 1000)), QUANTITY_PLACES));
}

/** A quantity up to 1000 with three decimal places and a price up to 5000 with two. */
export function randomLine(random: (limit: number) => number): PricedQuantity {
  return {
    quantity: toText(BigInt(1 + random(999_999)), QUANTITY_PLACES),
    price: toText(BigInt(random(500_000)), PRICE_PLACES),
  };
}
