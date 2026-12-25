import { randomBytes, randomUUID } from 'node:crypto';

import { expect } from '@playwright/test';

import { addCopiesOfRow, changedTables, countRows, readRows, type Row } from './database.js';
import { type ExactDocument, type ExactStock, type ExactWarehouse, exactSum, exactWarehouse } from './exact-stock.js';
import { mappingOf } from './json.js';
import {
  cookingOf,
  correctionOf,
  costOf,
  type Ingredient,
  KitchenApi,
  type Preparation,
  recipeOf,
  type RecipeBody,
} from './kitchen-api.js';
import type { StatusAnswer } from './status-api.js';
import { type DocumentBody, documentLine, documentOf, minutesAgo, type Named, type StockItem, type StockRow, type User } from './stock-api.js';
import { SCENARIO_ITEM, type StockSystem, test as base } from './stock-system.js';
import { plainAmount } from './training-shifts.js';

export { expect } from '@playwright/test';

const STOCK_ITEMS = 'rms.stock_items';

/** Group M brings them, and only they have recipes that no scenario has made. No scenario gives them other recipes. */
export const SAUCE = 'Соус «Цезарь»';
export const GARLIC_OIL = 'Чесночное масло';
export const DRESSING = 'Заправка для салата';
export const OLIVE_OIL = 'Масло оливковое';
export const MUSTARD = 'Горчица дижонская';
export const PARMESAN = 'Сыр пармезан';
export const GARLIC = 'Чеснок';
export const LEMON_JUICE = 'Сок лимонный';

/** One of group M in every unit, to be copied. */
const PATTERNS = {
  goods: { kg: 'Чеснок', l: 'Масло оливковое', piece: 'Яйцо' },
  preparation: { kg: SAUCE, l: GARLIC_OIL },
} as const;

export function answerText({ status, body }: StatusAnswer): string {
  return `${status}: ${JSON.stringify(body)}`;
}

/** What scenarios of ticket 07 do with the running system. Every scenario makes items and warehouses of its own. */
export class Kitchen {
  readonly stock: StockSystem;
  readonly api: KitchenApi;

  constructor(stock: StockSystem) {
    this.stock = stock;
    this.api = new KitchenApi(stock.api);
  }

  goods(unit: 'kg' | 'l' | 'piece' = 'kg'): Promise<StockItem> {
    return this.#newItem('товар', PATTERNS.goods[unit]);
  }

  /** Without a recipe. */
  preparation(unit: 'kg' | 'l' = 'kg'): Promise<StockItem> {
    return this.#newItem('заготовка', PATTERNS.preparation[unit]);
  }

  async manyGoods(count: number): Promise<Named[]> {
    const pattern = await this.stock.item(PATTERNS.goods.kg);
    const copies = Array.from({ length: count }, () => ({ id: randomUUID(), name: newName('товар') }));
    addCopiesOfRow(this.stock.container, STOCK_ITEMS, copies, pattern.id);
    return copies;
  }

  async #newItem(word: string, pattern: string): Promise<StockItem> {
    // Says which item the group lacks, if it does.
    const { id, unit } = await this.stock.item(pattern);
    const item = { id: randomUUID(), name: newName(word) };
    addCopiesOfRow(this.stock.container, STOCK_ITEMS, [item], id);
    return { ...item, unit };
  }

  async preparationNamed(name: string): Promise<Preparation> {
    const all = await this.api.preparations();
    const found = all.find((one) => one.name === name);
    if (!found) throw new Error(`There is no "${name}" among ${all.map((one) => one.name).join(', ')}`);
    return found;
  }

  async record(recipe: RecipeBody, user?: User): Promise<RecipeBody> {
    const answer = await this.api.sendRecipe(recipe, user ?? (await this.stock.user()));
    if (answer.status !== 201) throw new Error(`The recipe was not recorded, ${answerText(answer)}`);
    return recipe;
  }

  /** Records a recipe that has been in force for years. */
  recipe(preparation: Named, output: string, ingredients: readonly Ingredient[], changes: Partial<RecipeBody> = {}): Promise<RecipeBody> {
    return this.record(recipeOf(preparation, output, ingredients, changes));
  }

  async cook(warehouse: Named, recipe: RecipeBody, quantity: string, changes: { readonly happenedAt?: string } = {}): Promise<StatusAnswer> {
    const answer = await this.api.sendCooking(cookingOf(warehouse, recipe, quantity, changes), await this.stock.user());
    if (answer.status !== 201) throw new Error(`The cooking was not recorded, ${answerText(answer)}`);
    return answer;
  }

  async rows(warehouse: Named): Promise<Map<string, StockRow>> {
    return new Map((await this.stock.api.stock(warehouse)).map((row) => [row.stockItemId, row]));
  }

  async recalculate(): Promise<string> {
    const { exitCode, output } = await this.stock.system.runCommand('stock:recalculate');
    expect(exitCode, output).toBe(0);
    return output;
  }

  /** Does something that must leave no trace in any table. */
  async expectNoTrace(action: () => Promise<void>): Promise<void> {
    const before = countRows(this.stock.container);
    await action();
    expect(changedTables(before, countRows(this.stock.container)), 'tables with something new after a refusal').toEqual([]);
  }

  /** All rows of the tables that get something new from the action, as they were before it. */
  async tablesAddedTo(action: () => Promise<void>): Promise<Map<string, readonly Row[]>> {
    const { container } = this.stock;
    const before = countRows(container);
    const rows = new Map([...before.keys()].filter((name) => name.startsWith('rms.')).map((name) => [name, readRows(container, name)]));
    await action();
    const added = changedTables(before, countRows(container));
    return new Map([...rows].filter(([name]) => added.includes(name)));
  }
}

/** Ends with a letter: a digit right before a quantity would look like a part of it. */
function newName(word: string): string {
  return `${SCENARIO_ITEM} ${randomBytes(4).toString('hex')}, ${word}`;
}

/** So many minutes ago, or exactly this moment. */
type When = number | Date;

function momentOf(when: When): string {
  return typeof when === 'number' ? minutesAgo(when) : when.toISOString();
}

interface Recorded {
  readonly id: string;
  readonly happenedAt: number;
  document: ExactDocument;
  version: number;
}

function sameScale({ quantity, cost, averagePrice }: ExactStock): ExactStock {
  return { quantity: plainAmount(quantity), cost: plainAmount(cost), averagePrice: averagePrice === null ? null : plainAmount(averagePrice) };
}

/**
 * A warehouse of the running system and the same warehouse counted with whole numbers. Everything that is recorded goes
 * into both, and `check` compares all digits of all items.
 */
export class Ledger {
  readonly warehouse: Named;
  readonly #kitchen: Kitchen;
  /** In the order of recording. */
  readonly #recorded: Recorded[] = [];

  constructor(kitchen: Kitchen) {
    this.#kitchen = kitchen;
    this.warehouse = kitchen.stock.newWarehouse();
  }

  async open(lines: readonly (readonly [Named, string, string])[], when: When): Promise<string> {
    return this.#record('stocktake', lines, when);
  }

  async receive(lines: readonly (readonly [Named, string, string])[], when: When): Promise<string> {
    return this.#record('goods_receipt', lines, when);
  }

  async #record(kind: 'stocktake' | 'goods_receipt', lines: readonly (readonly [Named, string, string])[], when: When): Promise<string> {
    const body: DocumentBody = documentOf(
      this.warehouse,
      lines.map(([item, quantity, price]) => documentLine(item, quantity, price)),
      { happenedAt: momentOf(when) },
    );
    await this.#kitchen.stock.record(kind, body);
    const exact = lines.map(([item, quantity, price]) => ({ item: item.id, quantity, price }));
    this.#add(body.id, body.happenedAt, { kind, lines: exact });
    return body.id;
  }

  async cook(recipe: RecipeBody, quantity: string, when: When): Promise<StatusAnswer> {
    const happenedAt = momentOf(when);
    const answer = await this.#kitchen.cook(this.warehouse, recipe, quantity, { happenedAt });
    this.#add(String(mappingOf(answer.body)['id']), happenedAt, cookingDocument(recipe, quantity));
    expect(costOf(answer), 'the money of this cooking').toBe(this.costOfCooking(-1));
    return answer;
  }

  /** Whether the exact calculation finds enough for one more cooking, now and later. */
  canCook(recipe: RecipeBody, quantity: string, happenedAt: string): boolean {
    const next = { id: '', happenedAt: Date.parse(happenedAt), version: 1, document: cookingDocument(recipe, quantity) };
    try {
      exactWarehouse(inOrder([...this.#recorded, next]));
      return true;
    } catch {
      // This is how the calculation says that something is missing.
      return false;
    }
  }

  async correct(kind: 'stocktake' | 'goods_receipt', id: string, prices: Readonly<Record<number, string>>): Promise<StatusAnswer> {
    const found = this.#recorded.find((one) => one.id === id);
    if (!found || found.document.kind === 'cooking') throw new Error(`There is no ${kind} ${id}`);
    const body = correctionOf(found.version, prices);
    const answer = await this.#kitchen.api.sendCorrection(kind, id, body, await this.#kitchen.stock.user());
    if (answer.status !== 201) throw new Error(`The correction was not recorded, ${answerText(answer)}`);
    const lines = found.document.lines.map((line, index) => ({ ...line, price: prices[index + 1] ?? line.price }));
    found.document = { ...found.document, lines };
    found.version += 1;
    return answer;
  }

  #add(id: string, happenedAt: string, document: ExactDocument): void {
    this.#recorded.push({ id, happenedAt: Date.parse(happenedAt), document, version: 1 });
  }

  exact(): ExactWarehouse {
    return exactWarehouse(inOrder(this.#recorded));
  }

  exactRow(item: Named): ExactStock {
    const row = this.exact().items.get(item.id);
    if (!row) throw new Error(`Nothing has happened to "${item.name}"`);
    return sameScale(row);
  }

  /** The money of a cooking by its place among all documents in the order of recording, from the end if it is negative. */
  costOfCooking(place: number): string {
    const entry = this.#recorded.at(place);
    const cookings = inOrderOf(this.#recorded).filter(({ document }) => document.kind === 'cooking');
    const cost = this.exact().cookings[cookings.findIndex((one) => one === entry)]?.cost;
    if (cost === undefined) throw new Error('This document is not a cooking');
    return cost;
  }

  /** The cost of everything that has been brought into the warehouse. */
  brought(): string {
    const priced = this.#recorded.flatMap(({ document }) => (document.kind === 'cooking' ? [] : [document]));
    const costs = priced.map((document) => exactSum([...exactWarehouse([document]).items.values()].map(({ cost }) => cost)));
    return exactSum(costs);
  }

  async check(message: string): Promise<void> {
    const rows = await this.#kitchen.rows(this.warehouse);
    const { items } = this.exact();
    const shown = [...rows].map(([id, { quantity, cost, averagePrice }]) => [id, { quantity, cost, averagePrice }] as const);
    const expected = [...items].map(([id, row]) => [id, sameScale(row)] as const);
    expect(Object.fromEntries(shown), message).toEqual(Object.fromEntries(expected));
    expect(exactSum([...rows.values()].map(({ cost }) => cost)), `${message}: no money is lost or created`).toBe(this.brought());
  }
}

function cookingDocument({ preparationId, output, ingredients }: RecipeBody, quantity: string): ExactDocument {
  return {
    kind: 'cooking',
    item: preparationId,
    quantity,
    recipe: { output, ingredients: ingredients.map((one) => ({ item: one.stockItemId, quantity: one.quantity })) },
  };
}

/** By the moment, and at the same moment in the order of recording. */
function inOrderOf(recorded: readonly Recorded[]): Recorded[] {
  return recorded.toSorted((one, other) => one.happenedAt - other.happenedAt);
}

function inOrder(recorded: readonly Recorded[]): ExactDocument[] {
  return inOrderOf(recorded).map(({ document }) => document);
}

/** Goods for 600 roubles, exactly what 2 kg of the sauce of group M take. */
export const FOR_SAUCE = [
  { name: OLIVE_OIL, quantity: '1.2', price: '250' },
  { name: 'Яйцо', quantity: '10', price: '12' },
  { name: PARMESAN, quantity: '0.1', price: '1000' },
  { name: MUSTARD, quantity: '0.1', price: '300' },
  { name: LEMON_JUICE, quantity: '0.2', price: '250' },
] as const;

interface KitchenFixtures {
  readonly kitchen: Kitchen;
}

export const test = base.extend<KitchenFixtures>({
  kitchen: async ({ stock }, use) => {
    await use(new Kitchen(stock));
  },
});
