import { randomUUID } from 'node:crypto';

import { type Mapping, mappingOf, parseObjects } from './json.js';
import type { StatusAnswer } from './status-api.js';
import { amount, DOCUMENT_PATHS, type DocumentKind, itemsOf, list, minutesAgo, type Named, RECIPE_RECORDED, type StockApi, text } from './stock-api.js';

export const COOKINGS = '/api/cookings';
export const RECIPES = '/api/recipes';
export const PREPARATIONS = '/api/preparations';

export interface Ingredient {
  readonly stockItemId: string;
  readonly quantity: string;
}
export interface RecipeBody {
  readonly id: string;
  readonly preparationId: string;
  /** A calendar day, `2026-01-01`. */
  readonly validFrom: string;
  /** How much comes out. */
  readonly output: string;
  readonly ingredients: readonly Ingredient[];
}
export interface CookingBody {
  readonly id: string;
  readonly warehouseId: string;
  readonly happenedAt: string;
  readonly preparationId: string;
  /** What has really come out. */
  readonly quantity: string;
  /** The recipe that the person has seen. */
  readonly recipeId: string;
}
export interface CorrectionBody {
  readonly id: string;
  /** The version that the person has seen. */
  readonly version: number;
  readonly prices: readonly { readonly lineNumber: number; readonly price: string }[];
}

export interface ShownIngredient extends Ingredient {
  readonly name: string;
  readonly unit: string;
  readonly kind: string;
}
export interface Recipe {
  readonly id: string;
  readonly validFrom: string;
  readonly output: string;
  readonly ingredients: readonly ShownIngredient[];
  readonly userName: string;
  readonly recordedAt: string;
}
export interface Preparation extends Named {
  readonly unit: string;
  readonly recipes: readonly Recipe[];
}

export interface Shortage {
  readonly stockItemId: string;
  readonly name: string;
  readonly unit: string;
  readonly needed: string;
  readonly available: string;
}

export interface ShownDocument {
  readonly id: string;
  readonly kind: string;
  readonly version: number;
  readonly warehouseName: string;
  readonly happenedAt: string;
  readonly userName: string;
  /** By their numbers. The price is not there for a cooking. */
  readonly lines: readonly { readonly lineNumber: number; readonly name: string; readonly unit: string; readonly quantity: string; readonly price?: string }[];
  readonly preparation?: { readonly name: string; readonly unit: string; readonly quantity: string };
}

/** Amounts in the order of the names: the contract does not say in which order ingredients come. */
function byName<T extends Named | { readonly name: string }>(all: readonly T[]): T[] {
  return all.toSorted((one, other) => (one.name < other.name ? -1 : 1));
}

function objects(source: Mapping, name: string): Mapping[] {
  return parseObjects(JSON.stringify(source[name] ?? null));
}

export function readRecipe(source: Mapping): Recipe {
  return {
    id: text(source, 'id'),
    validFrom: text(source, 'validFrom'),
    output: amount(source, 'output'),
    userName: text(source, 'userName'),
    recordedAt: text(source, 'recordedAt'),
    ingredients: byName(
      objects(source, 'ingredients').map((ingredient) => ({
        stockItemId: text(ingredient, 'stockItemId'),
        name: text(ingredient, 'name'),
        unit: text(ingredient, 'unit'),
        kind: text(ingredient, 'kind'),
        quantity: amount(ingredient, 'quantity'),
      })),
    ),
  };
}

export function readMade(source: Mapping): { name: string; unit: string; quantity: string } {
  const made = mappingOf(source['preparation']);
  return { name: text(made, 'name'), unit: text(made, 'unit'), quantity: amount(made, 'quantity') };
}

/** The refusal of a cooking that lacks something. */
export function shortagesOf(answer: StatusAnswer): Shortage[] {
  return byName(
    objects(mappingOf(answer.body), 'shortages').map((shortage) => ({
      stockItemId: text(shortage, 'stockItemId'),
      name: text(shortage, 'name'),
      unit: text(shortage, 'unit'),
      needed: amount(shortage, 'needed'),
      available: amount(shortage, 'available'),
    })),
  );
}

/** What this cooking has cost, exact. */
export function costOf(answer: StatusAnswer): string {
  return amount(mappingOf(answer.body), 'cost');
}

/** Everything in the answer to a cooking or a correction, whatever way its numbers are written. */
export function contentOf(answer: StatusAnswer): object {
  const body = mappingOf(answer.body);
  const items = itemsOf(answer).toSorted((one, other) => (one.stockItemId < other.stockItemId ? -1 : 1));
  if ('cost' in body) return { id: body['id'], cost: costOf(answer), items };
  return { id: body['id'], items, before: Object.fromEntries(averagesBefore(answer)) };
}

/** Average prices before a correction by the id of the item. */
export function averagesBefore(answer: StatusAnswer): Map<string, string | null> {
  return new Map(
    objects(mappingOf(answer.body), 'items').map((item) => [
      text(item, 'stockItemId'),
      item['averagePriceBefore'] === null ? null : amount(item, 'averagePriceBefore'),
    ]),
  );
}

/** Addresses of ticket 07 of one system. */
export class KitchenApi {
  readonly #api: StockApi;

  constructor(api: StockApi) {
    this.#api = api;
  }

  /** The calendar day of the venue, as the server tells it. */
  async today(): Promise<string> {
    const answer = await this.#api.ask(PREPARATIONS);
    if (answer.status !== 200) throw new Error(`Expected "today", got ${answer.status}: ${JSON.stringify(answer.body)}`);
    return text(mappingOf(answer.body), 'today');
  }

  async preparations(): Promise<Preparation[]> {
    return list(await this.#api.ask(PREPARATIONS), 'preparations').map((source) => ({
      id: text(source, 'id'),
      name: text(source, 'name'),
      unit: text(source, 'unit'),
      recipes: objects(source, 'recipes').map(readRecipe),
    }));
  }

  async document(id: string): Promise<ShownDocument> {
    const { status, body } = await this.#api.ask(`/api/documents/${id}`);
    if (status !== 200) throw new Error(`Expected a document, got ${status}: ${JSON.stringify(body)}`);
    const source = mappingOf(body);
    const lines = objects(source, 'lines').map((line) => ({
      lineNumber: Number(line['lineNumber']),
      name: text(line, 'name'),
      unit: text(line, 'unit'),
      quantity: amount(line, 'quantity'),
      ...('price' in line ? { price: amount(line, 'price') } : {}),
    }));
    return {
      id: text(source, 'id'),
      kind: text(source, 'kind'),
      version: Number(source['version']),
      warehouseName: text(source, 'warehouseName'),
      happenedAt: text(source, 'happenedAt'),
      userName: text(source, 'userName'),
      lines: lines.toSorted((one, other) => one.lineNumber - other.lineNumber),
      ...('preparation' in source ? { preparation: readMade(source) } : {}),
    };
  }

  /** The entries about recipes of preparations, the newest first. Those of dishes are for `sales-api.ts`. */
  async recipeEntries(): Promise<Mapping[]> {
    return (await this.#api.wholeAuditLog()).filter((entry) => entry['action'] === RECIPE_RECORDED && !('dish' in entry));
  }

  sendRecipe(body: unknown, user: Pick<Named, 'id'> | undefined): Promise<StatusAnswer> {
    return this.#api.post(RECIPES, body, user);
  }

  sendCooking(body: unknown, user: Pick<Named, 'id'> | undefined): Promise<StatusAnswer> {
    return this.#api.post(COOKINGS, body, user);
  }

  sendCorrection(kind: DocumentKind, documentId: string, body: unknown, user: Pick<Named, 'id'> | undefined): Promise<StatusAnswer> {
    return this.#api.post(`${DOCUMENT_PATHS[kind]}/${documentId}/corrections`, body, user);
  }
}

/** Long before anything that a scenario does. */
export const LONG_AGO = '2020-01-01';

export function take(item: Named, quantity: string): Ingredient {
  return { stockItemId: item.id, quantity };
}

export function recipeOf(
  preparation: Named,
  output: string,
  ingredients: readonly Ingredient[],
  changes: Partial<RecipeBody> = {},
): RecipeBody {
  return { id: randomUUID(), preparationId: preparation.id, validFrom: LONG_AGO, output, ingredients, ...changes };
}

/** A cooking of a minute ago with a new id, unless told otherwise. */
export function cookingOf(warehouse: Named, recipe: RecipeBody, quantity: string, changes: Partial<CookingBody> = {}): CookingBody {
  return {
    id: randomUUID(),
    warehouseId: warehouse.id,
    happenedAt: minutesAgo(1),
    preparationId: recipe.preparationId,
    quantity,
    recipeId: recipe.id,
    ...changes,
  };
}

/** New prices by the numbers of the lines, which begin with 1. */
export function correctionOf(version: number, prices: Readonly<Record<number, string>>, id: string = randomUUID()): CorrectionBody {
  return { id, version, prices: Object.entries(prices).map(([lineNumber, price]) => ({ lineNumber: Number(lineNumber), price })) };
}

/** The day that is so many days away from the given one. Days of a calendar have no time zone. */
export function dayAfter(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
