import { randomBytes, randomUUID } from 'node:crypto';

import { expect } from '@playwright/test';

import { query } from './database.js';
import {
  type ExactCountDocument,
  type ExactDifference,
  type ExactDocument,
  exactFoodCost,
  type ExactSaleDocument,
  exactSum,
  exactWarehouse,
  type ExactTaken,
  multiplyExact,
  type Price,
} from './exact-stock.js';
import { cookingOf, correctionOf, type Ingredient, LONG_AGO, type RecipeBody } from './kitchen-api.js';
import { answerText, type Kitchen, test as base } from './kitchen-system.js';
import { addRows } from './old-database.js';
import { type CostedShift, type Costing, type DishProblem, type DishRecipeBody, SalesApi, type ShiftDetails, type SoldDish, type TakenItem } from './sales-api.js';
import { type DocumentBody, type DocumentKind, documentLine, documentOf, type Named, type StockItem, type User } from './stock-api.js';
import { type CountBody, counted, type CountedRow, countedRowsOf, countOf, CountsApi } from './stock-counts-api.js';
import type { StockSystem } from './stock-system.js';
import type { TrainingLine, TrainingReceipt, TrainingShift } from './training-till.js';
import { momentOf, newShiftNumber, plainAmount, rowsOfList } from './training-shifts.js';

export { expect } from '@playwright/test';

/** Group M brings them. No scenario gives them other recipes or prices. */
export const CAESAR = { code: '00012', name: 'Салат «Цезарь»' } as const;
export const PASTA = { code: '00027', name: 'Паста карбонара' } as const;
/** Where the shifts of the training till come from if they do not say it themselves. */
export const DEFAULT_POINT_OF_SALE = '1b17ee6b-c499-4916-9347-fe854d3067b4';
export const PIZZA_WAREHOUSE = 'Склад пиццы на Речной';
const PIZZA_BRAND = 'Лукошко Пицца';

const MINUTE_MS = 60_000;
const MOSCOW_OFFSET_MS = 180 * MINUTE_MS;
/** One for RMS, the rest for scenarios that ask the till themselves. */
const PLACES = 3;

/** A dish as the till sells it. Whether RMS knows it is another matter. */
export interface TillDish {
  readonly code: string;
  readonly name: string;
}
/** A dish of RMS that is matched with the one of the till that has the code. */
export interface TradeDish extends Named, TillDish {
  readonly price: string;
}
export interface PointOfSale extends Named {
  readonly warehouse: Named;
}

type Lines = readonly (readonly [Named, string, string])[];

function shortName(word: string): string {
  // Ends with a letter: a digit right before a quantity would look like a part of it.
  return `${word} ${randomBytes(4).toString('hex')} на пробу`;
}

/** Where the shifts of a shop come from: the training till, or another iiko of the scenario. */
export interface ShiftSource {
  readonly put: (...shifts: readonly TrainingShift[]) => Promise<void> | void;
  /** What it calls its shifts, by their numbers. */
  readonly ids: () => Promise<Map<number, string>>;
}

export function trainingTillOf({ till }: StockSystem): ShiftSource {
  return {
    put: (...shifts) => till.putShifts(...shifts),
    async ids() {
      const answer = await till.withPlace((token) => till.listShifts(token, '2020-01-01', '2099-01-01'));
      return new Map(rowsOfList(answer.text).map((shift) => [Number(shift['sessionNumber']), String(shift['id'])]));
    },
  };
}

/** What scenarios of ticket 08 do with the running system. */
export class Trade {
  readonly kitchen: Kitchen;
  readonly stock: StockSystem;
  readonly api: SalesApi;
  readonly till: ShiftSource;

  constructor(kitchen: Kitchen, till = trainingTillOf(kitchen.stock)) {
    this.kitchen = kitchen;
    this.till = till;
    this.stock = kitchen.stock;
    this.api = new SalesApi(kitchen.stock.api);
  }

  get container(): string {
    return this.stock.container;
  }

  /** A dish that no other scenario knows, with a price since long ago. */
  dish({ price = '450', name = shortName('Блюдо') }: { readonly price?: string; readonly name?: string } = {}): TradeDish {
    const dish = { id: randomUUID(), name, code: `проба-${randomBytes(5).toString('hex')}`, price };
    const brand = query(this.container, `select id from rms.brands where name = '${PIZZA_BRAND}'`);
    addRows(this.container, 'rms.dishes', [{ id: dish.id, name, brand_id: brand }]);
    this.price(dish, price, LONG_AGO);
    addRows(this.container, 'rms.dish_matches', [{ till_dish_code: dish.code, dish_id: dish.id }]);
    return dish;
  }

  price(dish: Named, price: string, validFrom: string): void {
    addRows(this.container, 'rms.dish_prices', [{ dish_id: dish.id, valid_from: validFrom, price }]);
  }

  forgetPrices(dish: Named): void {
    query(this.container, `delete from rms.dish_prices where dish_id = '${dish.id}'`);
  }

  pointOfSale(warehouse: Named): PointOfSale {
    const point = { id: randomUUID(), name: shortName('Касса') };
    addRows(this.container, 'rms.points_of_sale', [{ ...point, warehouse_id: warehouse.id }]);
    return { ...point, warehouse };
  }

  async record(recipe: DishRecipeBody): Promise<DishRecipeBody> {
    const answer = await this.api.sendRecipe(recipe, await this.stock.user());
    if (answer.status !== 201) throw new Error(`The recipe was not recorded, ${answerText(answer)}`);
    return recipe;
  }
}

export function dishRecipeOf(dish: Named, ingredients: readonly Ingredient[], changes: Partial<DishRecipeBody> = {}): DishRecipeBody {
  return { id: randomUUID(), dishId: dish.id, validFrom: LONG_AGO, output: '1', ingredients, ...changes };
}

interface Recorded {
  readonly id: string;
  readonly at: number;
  document: Exclude<ExactDocument, ExactSaleDocument> | ExactCountDocument;
  version: number;
}

/** What somebody has counted, and what they were told about it then. */
interface RecordedCount {
  readonly body: CountBody;
  readonly told: ReadonlyMap<string, ExactDifference>;
}

/** All lines of one shift with the same moment and the same code. */
interface ExactSold {
  readonly at: number;
  readonly code: string;
  readonly names: Set<string>;
  readonly quantities: string[];
  readonly sums: string[];
  readonly receiptNumbers: Set<number>;
}

/** Something that has happened in the warehouse. */
interface Entry {
  readonly at: number;
  readonly isSale: boolean;
  readonly key: string;
  readonly document: ExactDocument | ExactCountDocument;
  readonly sold?: ExactSold;
  readonly countId?: string;
}

/** One sale as it has to be: everything of one dish at one moment of one shift. */
export interface ExpectedSale {
  readonly shift: number;
  readonly at: number;
  readonly dishCode: string;
  readonly dishName: string;
  readonly receiptNumbers: readonly number[];
  readonly quantity: string;
  readonly sum: string;
  /** Null if it is not known. */
  readonly cost: string | null;
  readonly taken: readonly ExactTaken[];
  /** The ingredients that no document had touched yet. */
  readonly missing: readonly string[];
}

/** What a document has brought of one item. */
export interface ExpectedDelivery {
  readonly id: string;
  readonly at: number;
  readonly kind: 'goods_receipt' | 'stocktake' | 'cooking';
  readonly quantity: string;
  /** Null for a cooking. */
  readonly price: string | null;
}

/** What a goods receipt has brought of one item, all of its lines together. */
export interface BroughtByReceipt {
  readonly receiptId: string;
  readonly itemId: string;
  readonly at: number;
  readonly quantity: string;
  readonly cost: string;
}

export interface ExpectedShift {
  readonly costing: Costing;
  readonly dishes: readonly SoldDish[];
  readonly taken: readonly TakenItem[];
}

export interface ShopOptions {
  /** RMS has never heard of the till. */
  readonly isUnknown?: boolean;
}

/**
 * A warehouse with a till of its own: in the running system and once more in whole numbers. Whatever is recorded or sold
 * goes into both, and `check` compares every digit of the stock and of the shifts. All moments are whole seconds counted
 * from one beginning, so that "at the same moment" is possible.
 */
export class Shop {
  readonly trade: Trade;
  readonly warehouse: Named;
  readonly point: PointOfSale;
  readonly #isUnknown: boolean;
  readonly #now = Math.floor(Date.now() / 1000) * 1000;
  /** In the order of recording. */
  readonly #recorded: Recorded[] = [];
  readonly #counts: RecordedCount[] = [];
  readonly #recipes: DishRecipeBody[] = [];
  readonly #dishes = new Map<string, TradeDish>();
  readonly #items = new Map<string, StockItem & { readonly kind: string }>();
  readonly #shifts = new Map<number, TrainingShift>();
  #tillIds = new Map<number, string>();
  #lastReceipt = 0;

  constructor(trade: Trade, { isUnknown = false }: ShopOptions = {}) {
    this.trade = trade;
    this.warehouse = trade.stock.newWarehouse();
    this.#isUnknown = isUnknown;
    this.point = isUnknown ? { id: randomUUID(), name: 'неизвестная', warehouse: this.warehouse } : trade.pointOfSale(this.warehouse);
  }

  /** RMS has never heard of its till. */
  get isUnknown(): boolean {
    return this.#isUnknown;
  }

  /** The moment so many minutes ago, for a document. */
  iso(minutes: number): string {
    return new Date(this.#now - minutes * MINUTE_MS).toISOString();
  }

  /** The same moment as the till writes it. */
  local(minutes: number): string {
    return new Date(this.#now - minutes * MINUTE_MS + MOSCOW_OFFSET_MS).toISOString().slice(0, 19);
  }

  async goods(unit: 'kg' | 'l' | 'piece' = 'kg'): Promise<StockItem> {
    return this.#remember(await this.trade.kitchen.goods(unit), 'goods');
  }

  async preparation(unit: 'kg' | 'l' = 'kg'): Promise<StockItem> {
    return this.#remember(await this.trade.kitchen.preparation(unit), 'preparation');
  }

  #remember(item: StockItem, kind: string): StockItem {
    this.#items.set(item.id, { ...item, kind });
    return item;
  }

  /** Items and dishes of another shop, or those of group M. */
  knows(dishes: readonly TradeDish[], items: readonly (StockItem & { readonly kind: string })[] = [], recipes: readonly DishRecipeBody[] = []): void {
    for (const dish of dishes) this.#dishes.set(dish.code, dish);
    for (const item of items) this.#items.set(item.id, item);
    this.#recipes.push(...recipes);
  }

  /** A dish with a recipe for one portion that has been in force for years. */
  async dish(ingredients: readonly Ingredient[], options: { readonly price?: string; readonly output?: string } = {}): Promise<TradeDish> {
    const dish = this.bareDish(options);
    await this.recipe(dish, ingredients, options.output === undefined ? {} : { output: options.output });
    return dish;
  }

  /** Matched, but without a recipe. */
  bareDish(options: { readonly price?: string } = {}): TradeDish {
    const dish = this.trade.dish(options);
    this.#dishes.set(dish.code, dish);
    return dish;
  }

  async recipe(dish: Named, ingredients: readonly Ingredient[], changes: Partial<DishRecipeBody> = {}): Promise<DishRecipeBody> {
    const recipe = await this.trade.record(dishRecipeOf(dish, ingredients, changes));
    this.#recipes.push(recipe);
    return recipe;
  }

  open(lines: Lines, minutes: number): Promise<string> {
    return this.#record('stocktake', lines, minutes);
  }

  receive(lines: Lines, minutes: number): Promise<string> {
    return this.#record('goods_receipt', lines, minutes);
  }

  async #record(kind: DocumentKind, lines: Lines, minutes: number): Promise<string> {
    const body = documentOf(this.warehouse, lines.map(([item, quantity, price]) => documentLine(item, quantity, price)), { happenedAt: this.iso(minutes) });
    await this.trade.stock.record(kind, body);
    this.remember(body, kind);
    return body.id;
  }

  /** The scenario has recorded a document itself. */
  remember({ id, happenedAt, lines }: DocumentBody, kind: DocumentKind): void {
    const exact = lines.map(({ stockItemId, quantity, price }) => ({ item: stockItemId, quantity, price }));
    this.#recorded.push({ id, at: Date.parse(happenedAt), document: { kind, lines: exact }, version: 1 });
  }

  async cook(recipe: RecipeBody, quantity: string, minutes: number): Promise<string> {
    const body = cookingOf(this.warehouse, recipe, quantity, { happenedAt: this.iso(minutes) });
    const answer = await this.trade.kitchen.api.sendCooking(body, await this.trade.stock.user());
    if (answer.status !== 201) throw new Error(`The cooking was not recorded, ${answerText(answer)}`);
    this.#recorded.push({ id: body.id, at: Date.parse(body.happenedAt), document: cookingDocument(recipe, quantity), version: 1 });
    return body.id;
  }

  async correct(kind: DocumentKind, id: string, prices: Readonly<Record<number, string>>): Promise<void> {
    const found = this.#recorded.find((one) => one.id === id);
    if (!found || found.document.kind === 'cooking' || found.document.kind === 'stock_count') throw new Error(`There is no ${kind} ${id}`);
    const answer = await this.trade.kitchen.api.sendCorrection(kind, id, correctionOf(found.version, prices), await this.trade.stock.user());
    if (answer.status !== 201) throw new Error(`The correction was not recorded, ${answerText(answer)}`);
    const lines = found.document.lines.map((line, index) => ({ ...line, price: prices[index + 1] ?? line.price }));
    found.document = { ...found.document, lines };
    found.version += 1;
  }

  /**
   * Counts some items and compares every digit of the answer. Everything that was sold before has to be written off. The
   * answer tells the stock of now, like the one to any other document.
   */
  async count(lines: readonly (readonly [Named, string])[], minutes: number, user?: User): Promise<readonly CountedRow[]> {
    const body = countOf(this.warehouse, lines.map(([item, quantity]) => counted(item, quantity)), { happenedAt: this.iso(minutes) });
    const answer = await new CountsApi(this.trade.stock.api).send(body, user ?? (await this.trade.stock.user()));
    if (answer.status !== 201) throw new Error(`The count was not recorded, ${answerText(answer)}`);
    this.rememberCount(body);
    const rows = countedRowsOf(answer);
    const { stock, counts } = this.exact();
    const expected = body.lines.map(({ stockItemId }) => [stockItemId, { ...stock[stockItemId], ...counts.get(body.id)?.get(stockItemId) }] as const);
    const shown = rows.map(({ stockItemId, name: _name, unit: _unit, ...numbers }) => [stockItemId, numbers] as const);
    expect(Object.fromEntries(shown), 'the answer to the count').toEqual(Object.fromEntries(expected));
    return rows;
  }

  /** The scenario has recorded a count itself. What the books say now is what its author was told. */
  rememberCount(body: CountBody): void {
    const lines = body.lines.map(({ stockItemId, quantity }) => ({ item: stockItemId, quantity }));
    this.#recorded.push({ id: body.id, at: Date.parse(body.happenedAt), document: { kind: 'stock_count', lines }, version: 1 });
    this.#counts.push({ body, told: this.exact().counts.get(body.id) ?? new Map() });
  }

  /** So many portions at the price of the dish, unless another sum is given. */
  line({ code, name, price }: TradeDish, quantity: string, sum = multiplyExact(price, quantity)): TrainingLine {
    return { dishCode: code, dishName: name, quantity, sum };
  }

  /** A receipt with the next number, paid so many minutes ago. */
  receipt(minutes: number, ...lines: readonly TrainingLine[]): TrainingReceipt {
    this.#lastReceipt += 1;
    return { number: this.#lastReceipt, closedAt: this.local(minutes), lines };
  }

  /** A closed shift that began long before its receipts, unless told otherwise. */
  shift(receipts: readonly TrainingReceipt[], changes: Partial<TrainingShift> = {}): TrainingShift {
    const openedAt = changes.openedAt ?? this.local(36 * 60);
    return {
      number: newShiftNumber(),
      accountingDay: openedAt.slice(0, 10),
      openedAt,
      closedAt: this.local(0),
      pointOfSale: this.point.id,
      receipts,
      ...changes,
    };
  }

  /** Puts all shifts of this shop into the till, the given ones in place of those with the same number. */
  async put(...shifts: readonly TrainingShift[]): Promise<void> {
    for (const shift of shifts) this.#shifts.set(shift.number, shift);
    await this.trade.till.put(...this.#shifts.values());
    if (this.#shifts.size > 1) this.#tillIds = await this.trade.till.ids();
  }

  /** Puts a shift into the till and waits until RMS has it with its costs. */
  async sell(shift: TrainingShift): Promise<ShiftDetails> {
    await this.put(shift);
    return this.costsOf(shift.number);
  }

  /** Waits until RMS shows the sum and the number of receipts that are in the till now, and has calculated the costs. */
  costsOf(number: number): Promise<ShiftDetails> {
    const shift = this.#shiftNumbered(number);
    const total = exactSum(shift.receipts.flatMap(({ lines }) => lines.map(({ sum }) => sum)));
    const isLoaded = (shown: CostedShift) =>
      shown.total === plainAmount(total) && shown.receiptCount === shift.receipts.length && (shown.closedAt === null) === (shift.closedAt === null);
    return this.trade.api.waitForCosts(number, isLoaded);
  }

  #shiftNumbered(number: number): TrainingShift {
    const shift = this.#shifts.get(number);
    if (!shift) throw new Error(`The till has no shift ${number}`);
    return shift;
  }

  /** The recipe of the dish on that day: the latest that has begun, of two with the same date the one recorded later. */
  #recipeOn(dish: Named, day: string): DishRecipeBody | undefined {
    const begun = this.#recipes.filter(({ dishId, validFrom }) => dishId === dish.id && validFrom <= day);
    return begun.toSorted((one, other) => (one.validFrom < other.validFrom ? -1 : Number(one.validFrom > other.validFrom))).at(-1);
  }

  /** What stays in the way of a cost before the stock is asked. */
  #problemOf(code: string, day: string): Exclude<DishProblem, 'no_price_yet'> | null {
    const dish = this.#dishes.get(code);
    if (!dish) return 'unmatched';
    if (!this.#recipeOn(dish, day)) return 'no_recipe';
    return this.#isUnknown ? 'no_warehouse' : null;
  }

  /** Everything that has happened here, in the order of happening, and what every shift has sold. */
  #history(): { readonly inOrder: readonly Entry[]; readonly soldIn: ReadonlyMap<number, readonly ExactSold[]> } {
    const entries: Entry[] = this.#recorded.map(({ id, at, document }, index) => ({
      at,
      isSale: false,
      key: String(index).padStart(9, '0'),
      document,
      ...(document.kind === 'stock_count' ? { countId: id } : {}),
    }));
    const soldIn = new Map([...this.#shifts.values()].map((shift) => [shift.number, soldOf(shift)] as const));
    for (const [number, sold] of soldIn) {
      const { accountingDay } = this.#shiftNumbered(number);
      for (const one of sold) {
        const dish = this.#dishes.get(one.code);
        const recipe = dish && this.#recipeOn(dish, accountingDay);
        const quantity = exactSum(one.quantities);
        if (this.#problemOf(one.code, accountingDay) !== null || !recipe || quantity === '0' || quantity.startsWith('-')) continue;
        const ingredients = recipe.ingredients.map(({ stockItemId, quantity: ofRecipe }) => ({ item: stockItemId, quantity: ofRecipe }));
        const document = { kind: 'sale', quantity, recipe: { output: recipe.output, ingredients } } as const;
        entries.push({ at: one.at, isSale: true, key: `${this.#tillIds.get(number) ?? ''} ${one.code}`, document, sold: one });
      }
    }
    const inOrder = entries.toSorted(
      (one, other) => one.at - other.at || Number(one.isSale) - Number(other.isSale) || (one.key < other.key ? -1 : Number(one.key > other.key)),
    );
    return { inOrder, soldIn };
  }

  /** The shifts of this shop that are in the till. */
  get tillShifts(): readonly TrainingShift[] {
    return [...this.#shifts.values()];
  }

  /** An item as the shop knows it. */
  itemOf(id: string): StockItem & { readonly kind: string } {
    const item = this.#items.get(id);
    if (!item) throw new Error(`The shop does not know the item ${id}`);
    return item;
  }

  /** Every document in force that has brought something of the item, with the quantity and the price of its first line. In the order of happening. */
  broughtBy(itemId: string): readonly ExpectedDelivery[] {
    const found = this.#recorded.flatMap(({ id, at, document }): ExpectedDelivery[] => {
      if (document.kind === 'stock_count') return [];
      if (document.kind === 'cooking') return document.item === itemId ? [{ id, at, kind: document.kind, quantity: document.quantity, price: null }] : [];
      const line = document.lines.find(({ item }) => item === itemId);
      return line ? [{ id, at, kind: document.kind, quantity: line.quantity, price: line.price }] : [];
    });
    return found.toSorted((one, other) => one.at - other.at);
  }

  /** What every goods receipt in force has brought, in the order of happening. An opening balance is no receipt. */
  get receipts(): readonly BroughtByReceipt[] {
    const found = this.#recorded.flatMap(({ id, at, document }) => {
      if (document.kind !== 'goods_receipt') return [];
      return [...Map.groupBy(document.lines, ({ item }) => item)].map(([itemId, lines]) => ({
        receiptId: id,
        itemId,
        at,
        quantity: exactSum(lines.map(({ quantity }) => quantity)),
        cost: exactSum(lines.map(({ quantity, price }) => multiplyExact(quantity, price))),
      }));
    });
    return found.toSorted((one, other) => one.at - other.at);
  }

  /** The last average price of every item that a document of before the moment has touched. */
  pricesBefore(moment: number): ReadonlyMap<string, Price | null> {
    const earlier = this.#history().inOrder.filter(({ at }) => at < moment);
    return exactWarehouse(earlier.map(({ document }) => document), { isAccepted: true }).lastPrices;
  }

  /** The stock and the shifts as they have to be. */
  exact(): {
    readonly stock: Record<string, object>;
    readonly difference: string;
    readonly shifts: ReadonlyMap<number, ExpectedShift>;
    readonly counts: ReadonlyMap<string, ReadonlyMap<string, ExactDifference>>;
    readonly sales: readonly ExpectedSale[];
  } {
    const { inOrder, soldIn } = this.#history();
    // Without a count a cooking that never had enough must not be here: the server should have refused it. With one the
    // order of recording decides, and nobody can tell it from the documents alone.
    const isAccepted = this.#counts.length > 0;
    const { items, sales, difference, counts } = exactWarehouse(inOrder.map(({ document }) => document), { isAccepted });
    const differences = new Map(inOrder.flatMap(({ countId }) => countId ?? []).map((id, index) => [id, counts[index] ?? new Map<string, ExactDifference>()] as const));
    const costs = new Map(inOrder.flatMap(({ sold }) => sold ?? []).map((sold, index) => [sold, sales[index]] as const));

    const costIn = (one: ExactSold, day: string): string | null => {
      if (this.#problemOf(one.code, day) !== null) return null;
      const sale = costs.get(one);
      return sale === undefined ? '0' : sale.cost;
    };
    const shifts = [...soldIn].map(([number, sold]) => {
      const day = this.#shiftNumbered(number).accountingDay;
      const costOf = (one: ExactSold) => costIn(one, day);
      const rows = [...Map.groupBy(sold, ({ code, names }) => JSON.stringify([code, [...names][0]])).values()].map((same): SoldDish => {
        const { code, names } = same[0] ?? { code: '', names: new Set<string>() };
        const known = this.#dishes.get(code);
        const own = same.map(costOf);
        const cost = own.includes(null) ? null : exactSum(own.map(String));
        const sum = exactSum(same.flatMap(({ sums }) => sums));
        return {
          dishCode: code,
          dishName: [...names].join(),
          dish: known ? { id: known.id, name: known.name } : null,
          quantity: exactSum(same.flatMap(({ quantities }) => quantities)),
          sum,
          cost,
          foodCost: plainOrNull(exactFoodCost(cost, sum)),
          problem: this.#problemOf(code, day) ?? (cost === null ? 'no_price_yet' : null),
        };
      });
      const all = sold.map((one) => ({ cost: costOf(one), sums: one.sums }));
      const known = all.flatMap(({ cost }) => cost ?? []);
      const cost = known.length === 0 ? null : exactSum(known);
      const revenue = exactSum(all.flatMap(({ sums }) => sums));
      const taken = Map.groupBy(sold.flatMap((one) => costs.get(one)?.taken ?? []), ({ item }) => item);
      const expected: ExpectedShift = {
        costing: {
          state: 'calculated',
          cost,
          foodCost: plainOrNull(exactFoodCost(cost, revenue)),
          revenueWithoutCost: exactSum(all.flatMap((one) => (one.cost === null ? one.sums : []))),
        },
        dishes: rows,
        taken: [...taken].map(([id, own]) => {
          const { name, unit, kind } = this.itemOf(id);
          return { stockItemId: id, name, unit, kind, quantity: exactSum(own.map(({ quantity }) => quantity)), cost: exactSum(own.map((one) => one.cost)) };
        }),
      };
      return [number, expected] as const;
    });
    const stock = [...items].map(([id, row]) => {
      const averagePrice = plainOrNull(row.averagePrice);
      return [id, { quantity: row.quantity, cost: row.cost, averagePrice }] as const;
    });
    const recipes = new Map(inOrder.flatMap(({ sold, document }) => (sold && document.kind === 'sale' ? [[sold, document.recipe.ingredients.map(({ item }) => item)] as const] : [])));
    const expectedSales = [...soldIn].flatMap(([number, sold]) =>
      sold.map((one): ExpectedSale => ({
        shift: number,
        at: one.at,
        dishCode: one.code,
        dishName: [...one.names].join(),
        receiptNumbers: [...one.receiptNumbers].toSorted((first, second) => first - second),
        quantity: exactSum(one.quantities),
        sum: exactSum(one.sums),
        cost: costIn(one, this.#shiftNumbered(number).accountingDay),
        taken: costs.get(one)?.taken ?? [],
        missing: (recipes.get(one) ?? []).filter((id) => !costs.get(one)?.taken.some(({ item }) => item === id)),
      })),
    );
    return { stock: Object.fromEntries(stock), difference, shifts: new Map(shifts), counts: differences, sales: expectedSales };
  }

  /** The cost of everything that has been brought into the warehouse. */
  brought(): string {
    const priced = this.#recorded.flatMap(({ document }) => (document.kind === 'goods_receipt' || document.kind === 'stocktake' ? document.lines : []));
    return exactSum(priced.map(({ quantity, price }) => multiplyExact(quantity, price)));
  }

  async readStock(): Promise<Record<string, object>> {
    const rows = await this.trade.stock.api.stock(this.warehouse);
    return Object.fromEntries(rows.map(({ stockItemId, quantity, cost, averagePrice }) => [stockItemId, { quantity, cost, averagePrice }]));
  }

  /** Every count as RMS shows it now: the figures of now, those of the first answer, and the two sums. */
  async #checkCounts(message: string, counts: ReadonlyMap<string, ReadonlyMap<string, ExactDifference>>): Promise<void> {
    const api = new CountsApi(this.trade.stock.api);
    for (const { body, told } of this.#counts) {
      const { lines, shortageCost, surplusCost } = await api.show(body.id);
      const now = counts.get(body.id);
      const shown = lines.map(({ stockItemId, counted: quantity, bookQuantity, quantityDifference, costDifference, atRecording }) => ({
        stockItemId,
        quantity,
        now: { bookQuantity, quantityDifference, costDifference },
        atRecording,
      }));
      const expected = body.lines.map(({ stockItemId, quantity }) => ({
        stockItemId,
        quantity: plainAmount(quantity),
        now: now?.get(stockItemId),
        atRecording: told.get(stockItemId),
      }));
      expect(shown, `${message}: a count`).toEqual(expected);
      const costs = [...(now?.values() ?? [])].map(({ costDifference }) => costDifference);
      const missing = costs.filter((cost) => cost.startsWith('-')).map((cost) => cost.slice(1));
      expect(shortageCost, `${message}: everything that is missing`).toBe(exactSum(missing));
      expect(surplusCost, `${message}: everything that is too much`).toBe(exactSum(costs.filter((cost) => !cost.startsWith('-'))));
    }
  }

  /** Every digit of the stock, of all shifts and of all counts, and no money is lost or created. */
  async check(message: string): Promise<void> {
    const exact = this.exact();
    const shown = await Promise.all([...this.#shifts.keys()].map(async (number) => [number, await this.costsOf(number)] as const));
    expect(await this.readStock(), `${message}: the stock`).toEqual(exact.stock);
    for (const [number, details] of shown) expectShift(details, exact.shifts.get(number), `${message}, shift ${number}`);
    const inStock = (await this.trade.stock.api.stock(this.warehouse)).map(({ cost }) => cost);
    const sold = shown.flatMap(([, { taken }]) => taken.map(({ cost }) => cost));
    await this.#checkCounts(message, exact.counts);
    const surpluses = [...exact.counts.values()].flatMap((found) => [...found.values()].map(({ costDifference }) => costDifference));
    // A shortage is a surplus below zero here.
    expect(exactSum([...inStock, ...sold, exact.difference]), `${message}: no money is lost or created`).toBe(exactSum([this.brought(), ...surpluses]));
  }
}

/** Compares everything but the order of dishes with the same sum. */
export function expectShift(details: ShiftDetails, expected: ExpectedShift | undefined, message: string): void {
  if (!expected) throw new Error(`${message} is not known to the scenario`);
  const byCode = (dishes: readonly SoldDish[]) =>
    dishes.toSorted((one, other) => (`${one.dishCode} ${one.dishName}` < `${other.dishCode} ${other.dishName}` ? -1 : 1));
  const byId = (taken: readonly TakenItem[]) => taken.toSorted((one, other) => (one.stockItemId < other.stockItemId ? -1 : 1));
  expect(details.costing, `${message}: the shift`).toEqual(expected.costing);
  expect(byCode(details.dishes), `${message}: the dishes`).toEqual(byCode(expected.dishes));
  expect(byId(details.taken), `${message}: what was taken`).toEqual(byId(expected.taken));
}

function plainOrNull(amount: string | null): string | null {
  return amount === null ? null : plainAmount(amount);
}

function cookingDocument({ preparationId, output, ingredients }: RecipeBody, quantity: string): Recorded['document'] {
  const recipe = { output, ingredients: ingredients.map((one) => ({ item: one.stockItemId, quantity: one.quantity })) };
  return { kind: 'cooking', item: preparationId, quantity, recipe };
}

/** Joins the lines of a shift like the report of the till and RMS do it: by the moment of the receipt and by the code. */
function soldOf({ receipts }: TrainingShift): ExactSold[] {
  const moments = new Map<number | null, number>();
  for (const { number, closedAt } of receipts) {
    if (closedAt === undefined) throw new Error('The scenario has to know the time of every receipt');
    moments.set(number, Math.max(moments.get(number) ?? 0, momentOf(closedAt)));
  }
  const sold = new Map<string, ExactSold>();
  for (const { number, lines } of receipts) {
    const at = moments.get(number) ?? 0;
    for (const { dishCode, dishName, quantity, sum } of lines) {
      const key = `${at} ${dishCode}`;
      const one = sold.get(key) ?? { at, code: dishCode, names: new Set<string>(), quantities: [], sums: [], receiptNumbers: new Set<number>() };
      one.names.add(dishName);
      if (one.names.size > 1) throw new Error('Nobody has said how one sale is divided between two names');
      one.quantities.push(quantity);
      one.sums.push(sum);
      if (number !== null) one.receiptNumbers.add(number);
      sold.set(key, one);
    }
  }
  return [...sold.values()];
}

export interface TradeFixtures {
  readonly trade: Trade;
  /** A shop of its own for the scenario. */
  readonly shop: Shop;
}

export const test = base.extend<TradeFixtures>({
  trade: async ({ kitchen, stock }, use) => {
    await stock.till.reset();
    await stock.till.configure({ licensePlaces: PLACES });
    await use(new Trade(kitchen));
  },
  shop: async ({ trade }, use) => {
    await use(new Shop(trade));
  },
});
