import { type Mapping, mappingOf, parseObjects } from './json.js';
import { type Ingredient, type Recipe, readRecipe, RECIPES } from './kitchen-api.js';
import type { StatusAnswer } from './status-api.js';
import { amount, list, type Named, RECIPE_RECORDED, SHIFT_CORRECTED, type StockApi, text } from './stock-api.js';
import { waitFor } from './waiting.js';

export const DISHES = '/api/dishes';
export const SHIFTS = '/api/shifts';
/** RMS asks the till every second in the scenarios and calculates at the latest five seconds later. The rest is for a slow machine. */
const COSTING_TIMEOUT_MS = 30_000;

export interface Costing {
  readonly state: 'calculated' | 'calculating';
  readonly cost: string | null;
  readonly foodCost: string | null;
  readonly revenueWithoutCost: string;
}
export type DishProblem = 'unmatched' | 'no_recipe' | 'no_warehouse' | 'no_price_yet';
export interface SoldDish {
  readonly dishCode: string | null;
  readonly dishName: string | null;
  readonly dish: Named | null;
  readonly quantity: string;
  readonly sum: string;
  readonly cost: string | null;
  readonly foodCost: string | null;
  readonly problem: DishProblem | null;
}
export interface TakenItem {
  readonly stockItemId: string;
  readonly name: string;
  readonly unit: string;
  readonly kind: string;
  readonly quantity: string;
  readonly cost: string;
}
export interface ShiftVersion {
  readonly version: number;
  readonly loadedAt: string;
  readonly receiptCount: number;
  readonly total: string;
}
/** A shift of the list with what this ticket adds to it. */
export interface CostedShift {
  readonly id: string;
  readonly number: number;
  readonly accountingDay: string | null;
  readonly closedAt: string | null;
  readonly receiptCount: number;
  readonly total: string;
  readonly costing: Costing;
}
export interface ShiftDetails extends CostedShift {
  readonly pointOfSale: { readonly name: string; readonly warehouseName: string } | null;
  readonly dishes: readonly SoldDish[];
  readonly taken: readonly TakenItem[];
  readonly versions: readonly ShiftVersion[];
}

export interface Dish extends Named {
  readonly brandName: string;
  readonly price: string | null;
  readonly recipes: readonly Recipe[];
}
export interface DishRecipeBody {
  readonly id: string;
  readonly dishId: string;
  readonly validFrom: string;
  /** Portions. */
  readonly output: string;
  readonly ingredients: readonly Ingredient[];
}

function amountOrNull(source: Mapping, name: string): string | null {
  return source[name] === null ? null : amount(source, name);
}

function textOrNull(source: Mapping, name: string): string | null {
  return source[name] === null ? null : text(source, name);
}

function objects(source: Mapping, name: string): Mapping[] {
  return parseObjects(JSON.stringify(source[name] ?? null));
}

function oneOf<T extends string>(source: Mapping, name: string, known: readonly T[]): T {
  const found = known.find((one) => one === source[name]);
  if (found === undefined) throw new Error(`Expected one of ${known.join(', ')} in "${name}" of ${JSON.stringify(source)}`);
  return found;
}

const PROBLEMS: readonly DishProblem[] = ['unmatched', 'no_recipe', 'no_warehouse', 'no_price_yet'];

function readCosting(shift: Mapping): Costing {
  if (!('costing' in shift)) throw new Error(`There is no "costing" in the shift ${JSON.stringify(shift)}`);
  const source = mappingOf(shift['costing']);
  return {
    state: oneOf(source, 'state', ['calculated', 'calculating']),
    cost: amountOrNull(source, 'cost'),
    foodCost: amountOrNull(source, 'foodCost'),
    revenueWithoutCost: amount(source, 'revenueWithoutCost'),
  };
}

function readCostedShift(source: Mapping): CostedShift {
  return {
    id: text(source, 'id'),
    number: Number(source['number']),
    accountingDay: textOrNull(source, 'accountingDay'),
    closedAt: textOrNull(source, 'closedAt'),
    receiptCount: Number(source['receiptCount']),
    total: amount(source, 'total'),
    costing: readCosting(source),
  };
}

function readDish(source: Mapping): SoldDish {
  const dish = source['dish'] === null ? null : mappingOf(source['dish']);
  return {
    dishCode: textOrNull(source, 'dishCode'),
    dishName: textOrNull(source, 'dishName'),
    dish: dish && { id: text(dish, 'id'), name: text(dish, 'name') },
    quantity: amount(source, 'quantity'),
    sum: amount(source, 'sum'),
    cost: amountOrNull(source, 'cost'),
    foodCost: amountOrNull(source, 'foodCost'),
    problem: source['problem'] === null ? null : oneOf(source, 'problem', PROBLEMS),
  };
}

export function readShiftDetails(source: Mapping): ShiftDetails {
  if (!('pointOfSale' in source)) throw new Error(`There is no "pointOfSale" in ${JSON.stringify(source)}`);
  const point = source['pointOfSale'] === null ? null : mappingOf(source['pointOfSale']);
  return {
    ...readCostedShift(source),
    pointOfSale: point && { name: text(point, 'name'), warehouseName: text(point, 'warehouseName') },
    dishes: objects(source, 'dishes').map(readDish),
    taken: objects(source, 'taken').map((taken) => ({
      stockItemId: text(taken, 'stockItemId'),
      name: text(taken, 'name'),
      unit: text(taken, 'unit'),
      kind: text(taken, 'kind'),
      quantity: amount(taken, 'quantity'),
      cost: amount(taken, 'cost'),
    })),
    versions: objects(source, 'versions').map((version) => ({
      version: Number(version['version']),
      loadedAt: text(version, 'loadedAt'),
      receiptCount: Number(version['receiptCount']),
      total: amount(version, 'total'),
    })),
  };
}

/** Addresses of ticket 08 of one system. */
export class SalesApi {
  readonly #api: StockApi;

  constructor(api: StockApi) {
    this.#api = api;
  }

  askForShift(id: string): Promise<StatusAnswer> {
    return this.#api.ask(`${SHIFTS}/${id}`);
  }

  async shifts(): Promise<CostedShift[]> {
    return list(await this.#api.ask(SHIFTS), 'shifts').map(readCostedShift);
  }

  async details(id: string): Promise<ShiftDetails> {
    const { status, body } = await this.askForShift(id);
    if (status !== 200) throw new Error(`Expected the shift ${id}, got ${status}: ${JSON.stringify(body)}`);
    return readShiftDetails(mappingOf(body));
  }

  /** The names of what had no price yet when the dish was sold, in the order of the answer, by the code of the dish. */
  async missingIn(id: string): Promise<Map<string | null, string[]>> {
    const { status, body } = await this.askForShift(id);
    if (status !== 200) throw new Error(`Expected the shift ${id}, got ${status}: ${JSON.stringify(body)}`);
    return new Map(objects(mappingOf(body), 'dishes').map((dish) => [textOrNull(dish, 'dishCode'), objects(dish, 'missing').map((item) => text(item, 'name'))]));
  }

  /** The newest shift with this number, as the list shows it. */
  async shiftWithNumber(number: number): Promise<CostedShift | undefined> {
    const entries = list(await this.#api.ask(SHIFTS), 'shifts');
    const found = entries.find((shift) => shift['number'] === number);
    return found && readCostedShift(found);
  }

  /**
   * Waits until RMS says that the numbers of the shift are calculated, and looks at them only then: a shift that says so
   * too early is found out.
   */
  async waitForCosts(number: number, isExpected: (shift: CostedShift) => boolean = () => true): Promise<ShiftDetails> {
    let last: CostedShift | undefined;
    const { id } = await waitFor(`the costs of shift ${number}`, COSTING_TIMEOUT_MS, async () => {
      last = await this.shiftWithNumber(number);
      return last && isExpected(last) && last.costing.state === 'calculated' ? last : undefined;
    }).catch((error: unknown) => {
      throw new Error(`The costs of shift ${number} never came: ${JSON.stringify(last)}`, { cause: error });
    });
    return this.details(id);
  }

  async dishes(): Promise<{ readonly today: string; readonly dishes: readonly Dish[] }> {
    const answer = await this.#api.ask(DISHES);
    const dishes = list(answer, 'dishes').map((source) => ({
      id: text(source, 'id'),
      name: text(source, 'name'),
      brandName: text(source, 'brandName'),
      price: amountOrNull(source, 'price'),
      recipes: objects(source, 'recipes').map(readRecipe),
    }));
    return { today: text(mappingOf(answer.body), 'today'), dishes };
  }

  /** The entries about shifts that the till has corrected, the newest first. */
  async correctionsOf(shiftId: string): Promise<Mapping[]> {
    const entries = (await this.#api.wholeAuditLog()).filter(({ action }) => action === SHIFT_CORRECTED);
    return entries.filter(({ shift }) => mappingOf(shift)['id'] === shiftId);
  }

  async recipeEntriesOf(dish: Named): Promise<Mapping[]> {
    const entries = (await this.#api.wholeAuditLog()).filter(({ action }) => action === RECIPE_RECORDED);
    return entries.filter((entry) => mappingOf(entry['dish'])['name'] === dish.name);
  }

  sendRecipe(body: unknown, user: Pick<Named, 'id'> | undefined): Promise<StatusAnswer> {
    return this.#api.post(RECIPES, body, user);
  }
}
