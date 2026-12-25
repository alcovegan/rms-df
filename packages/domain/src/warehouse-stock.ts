import { type Decimal, decimal } from './decimal.ts';
import { compareEntries, type LedgerEntry, type RecordedCooking, type RecordedSale } from './ledger-entries.ts';
import { addMovement, bringIn, NOTHING, type StockBalance, takeOut } from './stock.ts';
import { sumOf } from './sums.ts';

/*
 * Everything that has happened in one warehouse, and what is there because of it. The balances and the costs of what was
 * sold follow from the documents and the sales alone (docs/adr/0005), so there is one way to get them: all of them in the
 * order of happening. The way need not begin at the first one: it leaves states behind, and from any of them it goes on to
 * the same end.
 */

/**
 * What was in the warehouse right before a moment. Everything that happened earlier is in it, and nothing of the moment
 * itself. So it stands between moments and never between two documents of the same one. It has every item that any earlier
 * document has touched, also if nothing is left of it.
 */
export interface WarehouseState {
  readonly before: Date;
  readonly balances: ReadonlyMap<string, StockBalance>;
}

/**
 * Another number whenever the calculation makes something else out of the same documents, or needs something in a state
 * that was not there before. States that were kept under another number are of no use any more.
 */
export const CALCULATION_VERSION = 2;

/** Whoever records something of now calculates at most about so many entries again. Every state has all items in it. */
export const ENTRIES_BETWEEN_STATES = 500;

export interface CalculationOptions {
  /** Where to begin instead of the first document. Then the entries are only those that happened at its moment or later. */
  readonly start?: WarehouseState | undefined;
  /** After how many entries the next state is kept. */
  readonly distance?: number;
}

export interface SaleCost {
  /** Of every ingredient, in the order of the sale. Undefined if no document has touched the item yet: then nothing was taken. */
  readonly ofIngredients: readonly (Decimal | undefined)[];
  /** Undefined if one of them is. */
  readonly total: Decimal | undefined;
}

export interface Calculation {
  readonly balances: Map<string, StockBalance>;
  /**
   * The states after `start`, in the order of time. Where they stand follows only from the entries: whoever begins at any
   * of them gets the same ones after it.
   */
  readonly states: readonly WarehouseState[];
  /** Of every sale among the entries, in the order of happening. */
  readonly sales: ReadonlyMap<RecordedSale, SaleCost>;
  /**
   * What came into a minus was worth so much more than the minus. Together with the cost of the stock and what the sales
   * have taken it is exactly what was brought in.
   */
  readonly difference: Decimal;
}

export interface Replay extends Calculation {
  /** The money of every cooking. */
  readonly costs: ReadonlyMap<RecordedCooking, Decimal>;
}

const ZERO = decimal('0');

export function refuseOlder(entries: readonly LedgerEntry[], start: WarehouseState | undefined): void {
  if (start && entries.some(({ happenedAt }) => happenedAt < start.before)) {
    throw new Error('An entry is older than the state to begin with');
  }
}

/** The balances while one entry after the other happens. */
class Warehouse {
  readonly balances: Map<string, StockBalance>;
  difference = ZERO;
  /** What sales have taken since the start. */
  readonly #sold = new Map<string, Decimal>();
  readonly #knowsEverything: boolean;

  constructor(start: WarehouseState | undefined) {
    this.balances = new Map(start?.balances);
    this.#knowsEverything = start === undefined;
  }

  bring(stockItemId: string, { balance, difference }: ReturnType<typeof bringIn>): void {
    this.balances.set(stockItemId, balance);
    this.difference = this.difference.plus(difference);
  }

  #take(stockItemId: string, before: StockBalance, quantity: Decimal): Decimal {
    const { balance, cost } = takeOut(before, quantity);
    this.balances.set(stockItemId, balance);
    return cost;
  }

  /** Whether there would be too little even if nothing had been sold. Whoever begins at a state cannot tell. */
  #hasNeverHadEnough(stockItemId: string, { quantity }: StockBalance, needed: Decimal): boolean {
    return this.#knowsEverything && needed.isMoreThan(quantity.plus(this.#sold.get(stockItemId) ?? ZERO));
  }

  /** Takes all ingredients and then adds the preparation with exactly their money. Tells how much that is. */
  cook({ stockItemId, quantity: made, ingredients }: RecordedCooking): Decimal {
    if (ZERO.isMoreThan(made)) throw new Error('A cooking cannot make less than zero');
    const costs = ingredients.map(({ stockItemId: item, quantity }) => {
      if (ZERO.isMoreThan(quantity)) throw new Error('A cooking cannot take less than zero');
      const before = this.balances.get(item) ?? NOTHING;
      if (quantity.isMoreThan(before.quantity) && this.#hasNeverHadEnough(item, before, quantity)) throw new Error('There is not enough of an ingredient');
      return this.#take(item, before, quantity);
    });
    const total = sumOf(costs);
    this.bring(stockItemId, bringIn(this.balances.get(stockItemId) ?? NOTHING, made, total));
    return total;
  }

  /** Never refused. What nobody has counted yet is not taken: accounting of an item begins with its first document. */
  sell({ ingredients }: RecordedSale): SaleCost {
    const ofIngredients = ingredients.map(({ stockItemId, quantity }) => {
      if (ZERO.isMoreThan(quantity)) throw new Error('A sale cannot take less than zero');
      const before = this.balances.get(stockItemId);
      if (!before) return undefined;
      this.#sold.set(stockItemId, quantity.plus(this.#sold.get(stockItemId) ?? ZERO));
      return this.#take(stockItemId, before, quantity);
    });
    const known = ofIngredients.filter((cost) => cost !== undefined);
    return { ofIngredients, total: known.length === ofIngredients.length ? sumOf(known) : undefined };
  }
}

/** Throws if a cooking takes what was never there: such a document is not recorded. */
export function replay(entries: readonly LedgerEntry[], { start, distance = ENTRIES_BETWEEN_STATES }: CalculationOptions): Replay {
  refuseOlder(entries, start);
  const warehouse = new Warehouse(start);
  const states: WarehouseState[] = [];
  const costs = new Map<RecordedCooking, Decimal>();
  const sales = new Map<RecordedSale, SaleCost>();
  let sinceState = 0;
  let last: Date | undefined;
  for (const entry of entries.toSorted(compareEntries)) {
    if (last && last < entry.happenedAt && sinceState >= distance) {
      states.push({ before: entry.happenedAt, balances: new Map(warehouse.balances) });
      sinceState = 0;
    }
    if (entry.kind === 'sale') sales.set(entry, warehouse.sell(entry));
    else if (entry.kind === 'cooking') costs.set(entry, warehouse.cook(entry));
    else warehouse.bring(entry.stockItemId, addMovement(warehouse.balances.get(entry.stockItemId), entry));
    last = entry.happenedAt;
    sinceState += 1;
  }
  const { balances, difference } = warehouse;
  return { balances, states, sales, difference, costs };
}

/** Balances of all items of one warehouse, what the sales cost, and the states to keep. The entries may come in any order. */
export function calculateWarehouse(entries: readonly LedgerEntry[], options: CalculationOptions = {}): Calculation {
  const { balances, states, sales, difference } = replay(entries, options);
  return { balances, states, sales, difference };
}

/** Only the balances, from the first document on. */
export function calculateStock(entries: readonly LedgerEntry[]): Map<string, StockBalance> {
  return replay(entries, {}).balances;
}
