/**
 * What the stock has to be, counted without the code of the product and without decimal fractions: whole thousandths of
 * a unit, whole kopecks and their products, all of them `bigint`.
 */
export const QUANTITY_PLACES = 3;
export const PRICE_PLACES = 2;
export const COST_PLACES = QUANTITY_PLACES + PRICE_PLACES;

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
export function toUnits(text: string, places: number): bigint {
  const [whole = '', fraction = ''] = text.split('.');
  if (!/^\d+$/.test(whole) || !/^\d*$/.test(fraction) || fraction.length > places) {
    throw new Error(`"${text}" does not fit into ${places} decimal places`);
  }
  return BigInt(whole + fraction.padEnd(places, '0'));
}

export function toText(units: bigint, places: number): string {
  if (units < 0n) return `-${toText(-units, places)}`;
  const digits = String(units).padStart(places + 1, '0');
  return `${digits.slice(0, -places)}.${digits.slice(-places)}`;
}

export function withoutZeros(text: string): string {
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
export interface ExactSaleDocument {
  readonly kind: 'sale';
  /** Portions, up to ten decimal places. */
  readonly quantity: string;
  readonly recipe: ExactRecipe;
}
/** A document the way the calculations `warehouse-stock` and `warehouse-sales` take it. Only the second one knows sales. */
export type ExactDocument =
  | { readonly kind: 'goods_receipt' | 'stocktake'; readonly lines: readonly ExactLine[] }
  | { readonly kind: 'cooking'; readonly item: string; readonly quantity: string; readonly recipe: ExactRecipe }
  | ExactSaleDocument;
/** What somebody has counted. Only the calculation `warehouse-counts` knows it. */
export interface ExactCountDocument {
  readonly kind: 'stock_count';
  /** Every item once. */
  readonly lines: readonly ExactIngredient[];
}

export interface ExactTaken extends ExactIngredient {
  readonly cost: string;
}
export interface ExactCooking {
  readonly cost: string;
  /** In the order of the recipe. */
  readonly taken: readonly ExactIngredient[];
}
export interface ExactSale {
  /** Null if an ingredient had no document before the sale. */
  readonly cost: string | null;
  /** What has really been taken, in the order of the recipe. */
  readonly taken: readonly ExactTaken[];
}
/** What the books said about a counted item, and by how much the count is more. Below zero something is missing. */
export interface ExactDifference {
  readonly bookQuantity: string;
  readonly quantityDifference: string;
  readonly costDifference: string;
}
export interface ExactWarehouse {
  readonly items: ReadonlyMap<string, ExactStock>;
  /** One for every cooking, in the order of the documents. */
  readonly cookings: readonly ExactCooking[];
  /** One for every sale, in the order of the documents. */
  readonly sales: readonly ExactSale[];
  /** What came into a minus was worth so much more than the minus itself. */
  readonly difference: string;
  /** One for every count, in the order of the documents: the differences by the item. */
  readonly counts: readonly ReadonlyMap<string, ExactDifference>[];
  /** The last average price of every item that a document has touched. Null if there has never been anything of it. */
  readonly lastPrices: ReadonlyMap<string, Price | null>;
}

/** A price as it is: money for a quantity, never divided. */
export interface Price {
  readonly cost: bigint;
  readonly quantity: bigint;
}

interface Balance {
  quantity: bigint;
  cost: bigint;
  /** What would be there without any sale and without a count that has found less. */
  withoutSales: bigint;
  /** Of the last moment with something in stock, or of a line about nothing if there never was anything. */
  lastPrice: Price | undefined;
  hasBeenAboveZero: boolean;
}

/** What a cooking takes of one ingredient. Cut, never rounded up. */
export function exactTaken(quantity: string, made: string, output: string): string {
  return withoutZeros(toText(takenUnits(quantity, made, output), LONG_PLACES));
}

function takenUnits(quantity: string, made: string, output: string): bigint {
  const [ofRecipe, ofOutput] = [quantity, output].map((text) => toUnits(text, QUANTITY_PLACES)) as [bigint, bigint];
  return (ofRecipe * toUnits(made, LONG_PLACES)) / ofOutput;
}

/** Exactly half goes up, and nothing here is below zero. */
function divideRounded(dividend: bigint, divisor: bigint): bigint {
  return (2n * dividend + divisor) / (2n * divisor);
}

function rememberPrice(balance: Balance): void {
  if (balance.quantity <= 0n) return;
  balance.lastPrice = { cost: balance.cost, quantity: balance.quantity };
  balance.hasBeenAboveZero = true;
}

/** Takes what is there at its average price and the rest at the last one. Returns the money. */
function takeOut(balance: Balance, units: bigint): bigint {
  const there = balance.quantity > 0n ? balance.quantity : 0n;
  if (units <= there) {
    const money = there === 0n ? 0n : divideRounded(balance.cost * units, there);
    balance.quantity -= units;
    balance.cost -= money;
    return money;
  }
  const ofStock = there === 0n ? 0n : balance.cost;
  const { lastPrice } = balance;
  const lacking = lastPrice === undefined ? 0n : divideRounded(lastPrice.cost * (units - there), lastPrice.quantity);
  balance.quantity -= units;
  balance.cost -= ofStock + lacking;
  return ofStock + lacking;
}

/** What comes closes a minus first. Returns by how much the closed part is worth more than the minus was. */
function bringIn(balance: Balance, units: bigint, money: bigint): bigint {
  let difference = 0n;
  if (balance.quantity < 0n && units > 0n) {
    const [lacking, owed] = [-balance.quantity, -balance.cost];
    const closed = units < lacking ? units : lacking;
    const worth = closed === units ? money : divideRounded(money * closed, units);
    const paid = closed === lacking ? owed : divideRounded(owed * closed, lacking);
    balance.cost += paid + money - worth;
    difference = worth - paid;
  } else {
    balance.cost += money;
  }
  balance.quantity += units;
  rememberPrice(balance);
  return difference;
}

/**
 * Afterwards there is exactly what was counted. What is missing leaves at the price of the stock, what is too much comes
 * at the last average price, and a minus is closed with exactly its own money. No count changes the last average price.
 */
function setCounted(balance: Balance, counted: bigint): ExactDifference {
  const { quantity, cost, lastPrice } = balance;
  const atLastPrice = (units: bigint) => (lastPrice === undefined ? 0n : divideRounded(lastPrice.cost * units, lastPrice.quantity));
  if (counted < quantity) balance.cost = cost - divideRounded(cost * (quantity - counted), quantity);
  else if (quantity < 0n) balance.cost = atLastPrice(counted);
  else balance.cost = cost + atLastPrice(counted - quantity);
  balance.quantity = counted;
  if (counted > balance.withoutSales) balance.withoutSales = counted;
  const shown = (units: bigint) => withoutZeros(toText(units, LONG_PLACES));
  return { bookQuantity: shown(quantity), quantityDifference: shown(counted - quantity), costDifference: shown(balance.cost - cost) };
}

function averageNow({ quantity, cost, lastPrice }: Balance): string | null {
  if (quantity === 0n) return null;
  const price = quantity > 0n ? { cost, quantity } : lastPrice;
  return price === undefined ? '0.00' : toText(divideRounded(100n * price.cost, price.quantity), PRICE_PLACES);
}

export interface ReplayOptions {
  /**
   * The server has recorded all of them. Then no cooking is refused any more: there was enough when it was recorded, and
   * whatever has come late since only makes it take at the last average.
   */
  readonly isAccepted?: boolean;
}

/**
 * A warehouse after its documents in the order of happening. Every number is a whole number of ten thousand millionths,
 * so nothing gets lost on the way. Throws if a cooking has not enough and neither a sale nor a count has taken it away,
 * and if something is counted that no document has touched.
 */
export function exactWarehouse(documents: readonly (ExactDocument | ExactCountDocument)[], { isAccepted = false }: ReplayOptions = {}): ExactWarehouse {
  const balances = new Map<string, Balance>();
  const cookings: ExactCooking[] = [];
  const sales: ExactSale[] = [];
  const counts: ReadonlyMap<string, ExactDifference>[] = [];
  let difference = 0n;
  const balanceOf = (item: string): Balance => {
    const balance = balances.get(item) ?? { quantity: 0n, cost: 0n, withoutSales: 0n, lastPrice: undefined, hasBeenAboveZero: false };
    balances.set(item, balance);
    return balance;
  };
  for (const document of documents) {
    if (document.kind === 'stock_count') {
      const found = document.lines.map(({ item, quantity }): [string, ExactDifference] => {
        const balance = balances.get(item);
        if (balance === undefined) throw new Error(`There is no opening balance of ${item}`);
        return [item, setCounted(balance, toUnits(quantity, LONG_PLACES))];
      });
      counts.push(new Map(found));
      continue;
    }
    if ('lines' in document) {
      for (const line of document.lines) {
        const balance = balanceOf(line.item);
        const [units, price] = [toUnits(line.quantity, QUANTITY_PLACES), toUnits(line.price, PRICE_PLACES)];
        const brought = units * 10n ** BigInt(LONG_PLACES - QUANTITY_PLACES);
        difference += bringIn(balance, brought, units * price * 10n ** BigInt(LONG_PLACES - COST_PLACES));
        balance.withoutSales += brought;
        if (units === 0n && !balance.hasBeenAboveZero) balance.lastPrice = { cost: price, quantity: 10n ** BigInt(PRICE_PLACES) };
      }
      continue;
    }
    const { recipe, quantity } = document;
    const wanted = recipe.ingredients.map(({ item, quantity: ofRecipe }) => ({ item, units: takenUnits(ofRecipe, quantity, recipe.output) }));
    if (document.kind === 'sale') {
      let cost = 0n;
      const taken: ExactTaken[] = [];
      for (const { item, units } of wanted) {
        const balance = balances.get(item);
        if (balance === undefined) continue;
        const money = takeOut(balance, units);
        cost += money;
        taken.push({ item, quantity: withoutZeros(toText(units, LONG_PLACES)), cost: withoutZeros(toText(money, LONG_PLACES)) });
      }
      sales.push({ cost: taken.length < wanted.length ? null : withoutZeros(toText(cost, LONG_PLACES)), taken });
      continue;
    }
    let cost = 0n;
    for (const { item, units } of wanted) {
      const balance = balanceOf(item);
      if (!isAccepted && units > balance.quantity && units > balance.withoutSales) throw new Error(`There is not enough of ${item}`);
      balance.withoutSales -= units;
      cost += takeOut(balance, units);
    }
    const made = balanceOf(document.item);
    const units = toUnits(quantity, LONG_PLACES);
    difference += bringIn(made, units, cost);
    made.withoutSales += units;
    const taken = wanted.map(({ item, units: amount }) => ({ item, quantity: withoutZeros(toText(amount, LONG_PLACES)) }));
    cookings.push({ cost: withoutZeros(toText(cost, LONG_PLACES)), taken });
  }
  const items = [...balances].map(([item, balance]): [string, ExactStock] => [
    item,
    {
      quantity: withoutZeros(toText(balance.quantity, LONG_PLACES)),
      cost: withoutZeros(toText(balance.cost, LONG_PLACES)),
      averagePrice: averageNow(balance),
    },
  ]);
  const lastPrices = new Map([...balances].map(([item, { lastPrice }]) => [item, lastPrice ?? null] as const));
  return { items: new Map(items), cookings, sales, difference: withoutZeros(toText(difference, LONG_PLACES)), counts, lastPrices };
}

/** A number of the API or of this file, also one below zero. */
function toSignedUnits(text: string): bigint {
  return text.startsWith('-') ? -toUnits(text.slice(1), LONG_PLACES) : toUnits(text, LONG_PLACES);
}

/** The sum of exact amounts, for example the cost of a whole warehouse. */
export function exactSum(amounts: readonly string[]): string {
  return withoutZeros(toText(amounts.reduce((sum, amount) => sum + toSignedUnits(amount), 0n), LONG_PLACES));
}

/** For numbers whose product has at most ten decimal places. */
export function multiplyExact(one: string, other: string): string {
  const product = toSignedUnits(one) * toSignedUnits(other);
  if (product % LONG_UNIT !== 0n) throw new Error(`${one} x ${other} has too many decimal places`);
  return withoutZeros(toText(product / LONG_UNIT, LONG_PLACES));
}

/** Rounded to kopecks and always with them: `5132.5` as `5132.50`. Exactly half a kopeck goes away from zero. */
export function inKopecks(amount: string): string {
  const units = toSignedUnits(amount);
  if (units >= 0n) return toText(divideRounded(units, LONG_UNIT / 100n), PRICE_PLACES);
  const kopecks = divideRounded(-units, LONG_UNIT / 100n);
  return toText(-kopecks, PRICE_PLACES);
}

/** The cost as a part of the revenue in percent with one decimal place, exactly half goes up. Null without a revenue. */
export function exactFoodCost(cost: string | null, revenue: string): string | null {
  const units = toSignedUnits(revenue);
  if (cost === null || units <= 0n) return null;
  return toText(divideRounded(1000n * toUnits(cost, LONG_PLACES), units), 1);
}

/** The smaller one of two exact amounts is the first one. */
export function compareExact(one: string, other: string): number {
  return Number(toSignedUnits(one) - toSignedUnits(other));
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
