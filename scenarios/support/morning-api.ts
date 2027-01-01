import { randomUUID } from 'node:crypto';

import { type Mapping, mappingOf, parseObjects } from './json.js';
import type { DishProblem, ShiftDetails, SoldDish } from './sales-api.js';
import type { StatusAnswer } from './status-api.js';
import { amount, type Named, type StockApi, TARGET_RECORDED, text } from './stock-api.js';
import { plainAmount } from './training-shifts.js';

export const MORNING = '/api/morning';
export const TARGETS = '/api/food-cost-targets';
/** So many days the charts show, the last one is yesterday. */
export const SHOWN_DAYS = 28;

export type DayState = 'calculated' | 'calculating';

/** The figures of one venue or of the whole group on one day. Money without zeros at the end. */
export interface Figures {
  readonly state: DayState;
  readonly shiftCount: number;
  readonly openShiftCount: number;
  readonly receiptCount: number;
  readonly revenue: string | null;
  readonly comparedRevenue: string | null;
  readonly cost: string | null;
  readonly foodCost: string | null;
  readonly revenueWithoutCost: string | null;
  readonly overspend: string | null;
  readonly deviation: string | null;
}
export interface ShownCause {
  readonly stockItemId: string;
  readonly name: string;
  readonly unit: string;
  readonly kind: string;
  readonly contribution: string;
  readonly averagePrice: string;
  readonly earlierAveragePrice: string;
}
/** An item that had no price yet when it was sold, and where. */
export interface MissingItem {
  readonly stockItemId: string;
  readonly name: string;
  readonly warehouseName: string;
}
export interface UnknownCost {
  readonly problem: DishProblem;
  readonly revenue: string;
  readonly dishNames: readonly string[];
  /** The server always tells it, the page gets along without it. Empty for every problem but `no_price_yet`. */
  readonly missing?: readonly MissingItem[];
}
export interface ChartDay {
  readonly day: string;
  readonly state: DayState;
  readonly revenue: string | null;
  readonly foodCost: string | null;
  readonly revenueWithoutCost: string | null;
  readonly overspend: string | null;
  readonly target: string | null;
}
export interface MorningVenue extends Figures {
  readonly id: string;
  readonly name: string;
  readonly city: string;
  readonly brandNames: readonly string[];
  readonly hasTill: boolean;
  readonly target: string | null;
  /** A target begins before yesterday. The server always tells it, the page gets along without it. */
  readonly hasEarlierTarget?: boolean;
  readonly causes: readonly ShownCause[];
  readonly unknownCosts: readonly UnknownCost[];
  readonly days: readonly ChartDay[];
}
export interface Morning {
  readonly day: string;
  readonly comparedDay: string;
  readonly exchange: Mapping;
  readonly group: Figures & { readonly target: string | null };
  readonly venues: readonly MorningVenue[];
  readonly unassigned: { readonly shiftCount: number; readonly revenue: string | null };
  readonly days: readonly ChartDay[];
}

export interface BroughtDocument {
  readonly id: string;
  readonly kind: string;
  readonly happenedAt: string;
  readonly userName: string;
  readonly quantity: string;
  readonly price: string | null;
  readonly ingredients: readonly { readonly name: string; readonly unit: string; readonly quantity: string }[];
}
export interface DayItem {
  readonly stockItemId: string;
  readonly name: string;
  readonly unit: string;
  readonly kind: string;
  readonly quantity: string;
  readonly cost: string;
  readonly averagePrice: string;
  readonly documents: readonly BroughtDocument[];
  readonly hasEarlierDocuments: boolean;
}
export type DayDish = SoldDish & { readonly overspend: string | null };
export interface VenueDay extends Figures {
  readonly venue: Named;
  readonly day: string;
  readonly target: string | null;
  readonly causes: readonly ShownCause[];
  readonly shifts: readonly Pick<ShiftDetails, 'id' | 'number' | 'total' | 'receiptCount' | 'accountingDay'>[];
  readonly dishes: readonly DayDish[];
  readonly items: readonly DayItem[];
}
export interface ShownSale {
  readonly shiftId: string;
  readonly shiftNumber: number;
  readonly soldAt: string;
  readonly receiptNumbers: readonly number[];
  readonly quantity: string;
  readonly sum: string;
  readonly cost: string | null;
}

export interface TargetBody {
  readonly id: string;
  readonly venueId: string;
  readonly percent: string;
}

function has(source: Mapping, name: string): unknown {
  if (!(name in source)) throw new Error(`There is no "${name}" in ${JSON.stringify(source).slice(0, 600)}`);
  return source[name];
}

function amountOrNull(source: Mapping, name: string): string | null {
  return has(source, name) === null ? null : amount(source, name);
}

function textOrNull(source: Mapping, name: string): string | null {
  return has(source, name) === null ? null : text(source, name);
}

function whole(source: Mapping, name: string): number {
  const value = has(source, name);
  if (typeof value !== 'number' || !Number.isInteger(value)) throw new Error(`Expected a whole number in "${name}" of ${JSON.stringify(source).slice(0, 600)}`);
  return value;
}

function truth(source: Mapping, name: string): boolean {
  const value = has(source, name);
  if (typeof value !== 'boolean') throw new Error(`Expected yes or no in "${name}"`);
  return value;
}

function objects(source: Mapping, name: string): Mapping[] {
  return parseObjects(JSON.stringify(has(source, name)));
}

function texts(source: Mapping, name: string): string[] {
  const value = has(source, name);
  if (!Array.isArray(value) || !value.every((one) => typeof one === 'string')) throw new Error(`Expected a list of texts in "${name}"`);
  return value;
}

function stateOf(source: Mapping): DayState {
  const state = has(source, 'state');
  if (state !== 'calculated' && state !== 'calculating') throw new Error(`Unknown state ${JSON.stringify(state)}`);
  return state;
}

export function readFigures(source: Mapping): Figures {
  return {
    state: stateOf(source),
    shiftCount: whole(source, 'shiftCount'),
    openShiftCount: whole(source, 'openShiftCount'),
    receiptCount: whole(source, 'receiptCount'),
    revenue: amountOrNull(source, 'revenue'),
    comparedRevenue: amountOrNull(source, 'comparedRevenue'),
    cost: amountOrNull(source, 'cost'),
    foodCost: percentOrNull(source, 'foodCost'),
    revenueWithoutCost: amountOrNull(source, 'revenueWithoutCost'),
    overspend: amountOrNull(source, 'overspend'),
    deviation: percentOrNull(source, 'deviation'),
  };
}

/** Exactly as it is written: without zeros at the end, and no minus before a zero. */
export function percentOrNull(source: Mapping, name: string): string | null {
  const value = textOrNull(source, name);
  if (value !== null && value !== plainAmount(value)) throw new Error(`"${name}" is written "${value}", expected "${plainAmount(value)}"`);
  return value;
}

function readCauses(source: Mapping): ShownCause[] {
  return objects(source, 'causes').map((cause) => ({
    stockItemId: text(cause, 'stockItemId'),
    name: text(cause, 'name'),
    unit: text(cause, 'unit'),
    kind: text(cause, 'kind'),
    contribution: amount(cause, 'contribution'),
    averagePrice: amount(cause, 'averagePrice'),
    earlierAveragePrice: amount(cause, 'earlierAveragePrice'),
  }));
}

export function readDays(source: Mapping): ChartDay[] {
  return objects(source, 'days').map((day) => ({
    day: text(day, 'day'),
    state: stateOf(day),
    revenue: amountOrNull(day, 'revenue'),
    foodCost: percentOrNull(day, 'foodCost'),
    revenueWithoutCost: amountOrNull(day, 'revenueWithoutCost'),
    overspend: amountOrNull(day, 'overspend'),
    target: percentOrNull(day, 'target'),
  }));
}

const PROBLEMS: readonly DishProblem[] = ['unmatched', 'no_recipe', 'no_warehouse', 'no_price_yet'];

function problemOf(source: Mapping): DishProblem | null {
  if (has(source, 'problem') === null) return null;
  const found = PROBLEMS.find((one) => one === source['problem']);
  if (!found) throw new Error(`Unknown problem ${JSON.stringify(source['problem'])}`);
  return found;
}

function readMissing(source: Mapping): MissingItem {
  return { stockItemId: text(source, 'stockItemId'), name: text(source, 'name'), warehouseName: text(source, 'warehouseName') };
}

function readVenue(source: Mapping): MorningVenue {
  return {
    ...readFigures(source),
    id: text(source, 'id'),
    name: text(source, 'name'),
    city: text(source, 'city'),
    brandNames: texts(source, 'brandNames'),
    hasTill: truth(source, 'hasTill'),
    target: percentOrNull(source, 'target'),
    hasEarlierTarget: truth(source, 'hasEarlierTarget'),
    causes: readCauses(source),
    unknownCosts: objects(source, 'unknownCosts').map((unknown) => {
      const problem = problemOf(unknown);
      if (!problem) throw new Error('A cost is unknown for a reason');
      return { problem, revenue: amount(unknown, 'revenue'), dishNames: texts(unknown, 'dishNames'), missing: objects(unknown, 'missing').map(readMissing) };
    }),
    days: readDays(source),
  };
}

function readDocument(source: Mapping): BroughtDocument {
  return {
    id: text(source, 'id'),
    kind: text(source, 'kind'),
    happenedAt: text(source, 'happenedAt'),
    userName: text(source, 'userName'),
    quantity: amount(source, 'quantity'),
    price: amountOrNull(source, 'price'),
    ingredients: objects(source, 'ingredients').map((one) => ({ name: text(one, 'name'), unit: text(one, 'unit'), quantity: amount(one, 'quantity') })),
  };
}

function readDish(source: Mapping): DayDish {
  const dish = has(source, 'dish') === null ? null : mappingOf(source['dish']);
  return {
    dishCode: textOrNull(source, 'dishCode'),
    dishName: textOrNull(source, 'dishName'),
    dish: dish && { id: text(dish, 'id'), name: text(dish, 'name') },
    quantity: amount(source, 'quantity'),
    sum: amount(source, 'sum'),
    cost: amountOrNull(source, 'cost'),
    foodCost: percentOrNull(source, 'foodCost'),
    problem: problemOf(source),
    overspend: amountOrNull(source, 'overspend'),
  };
}

export function bodyOf(answer: StatusAnswer, status = 200): Mapping {
  if (answer.status !== status) throw new Error(`Expected ${status}, got ${answer.status}: ${JSON.stringify(answer.body)}`);
  return mappingOf(answer.body);
}

export function readMorning(source: Mapping): Morning {
  const unassigned = mappingOf(has(source, 'unassigned'));
  const group = mappingOf(has(source, 'group'));
  return {
    day: text(source, 'day'),
    comparedDay: text(source, 'comparedDay'),
    exchange: mappingOf(has(source, 'exchange')),
    group: { ...readFigures(group), target: percentOrNull(group, 'target') },
    venues: objects(source, 'venues').map(readVenue),
    unassigned: { shiftCount: whole(unassigned, 'shiftCount'), revenue: amountOrNull(unassigned, 'revenue') },
    days: readDays(source),
  };
}

export function readVenueDay(source: Mapping): VenueDay {
  const venue = mappingOf(has(source, 'venue'));
  return {
    ...readFigures(source),
    venue: { id: text(venue, 'id'), name: text(venue, 'name') },
    day: text(source, 'day'),
    target: percentOrNull(source, 'target'),
    causes: readCauses(source),
    shifts: objects(source, 'shifts').map((shift) => ({
      id: text(shift, 'id'),
      number: whole(shift, 'number'),
      accountingDay: textOrNull(shift, 'accountingDay'),
      total: amount(shift, 'total'),
      receiptCount: whole(shift, 'receiptCount'),
    })),
    dishes: objects(source, 'dishes').map(readDish),
    items: objects(source, 'items').map((item) => ({
      stockItemId: text(item, 'stockItemId'),
      name: text(item, 'name'),
      unit: text(item, 'unit'),
      kind: text(item, 'kind'),
      quantity: amount(item, 'quantity'),
      cost: amount(item, 'cost'),
      averagePrice: amount(item, 'averagePrice'),
      documents: objects(item, 'documents').map(readDocument),
      hasEarlierDocuments: truth(item, 'hasEarlierDocuments'),
    })),
  };
}

export function targetOf(venue: Pick<Named, 'id'>, percent: string, id: string = randomUUID()): TargetBody {
  return { id, venueId: venue.id, percent };
}

/** Addresses of ticket 10 of one system. */
export class MorningApi {
  readonly #api: StockApi;

  constructor(api: StockApi) {
    this.#api = api;
  }

  ask(): Promise<StatusAnswer> {
    return this.#api.ask(MORNING);
  }

  async morning(): Promise<Morning> {
    return readMorning(bodyOf(await this.ask()));
  }

  askDay(venueId: string, day: string): Promise<StatusAnswer> {
    return this.#api.ask(dayAddress(venueId, day));
  }

  async venueDay(venueId: string, day: string): Promise<VenueDay> {
    return readVenueDay(bodyOf(await this.askDay(venueId, day)));
  }

  askSales(venueId: string, day: string, dish: { readonly code?: string | null; readonly name?: string | null }): Promise<StatusAnswer> {
    const query = new URLSearchParams();
    if (dish.code !== undefined && dish.code !== null) query.set('dishCode', dish.code);
    if (dish.name !== undefined && dish.name !== null) query.set('dishName', dish.name);
    return this.#api.ask(`${dayAddress(venueId, day)}/sales?${query.toString()}`);
  }

  async sales(venueId: string, day: string, dish: { readonly code?: string | null; readonly name?: string | null }): Promise<{ readonly count: number; readonly sales: readonly ShownSale[] }> {
    const body = bodyOf(await this.askSales(venueId, day, dish));
    const sales = objects(body, 'sales').map((sale): ShownSale => {
      const numbers = has(sale, 'receiptNumbers');
      if (!Array.isArray(numbers)) throw new Error('Expected a list of receipt numbers');
      return {
        shiftId: text(sale, 'shiftId'),
        shiftNumber: whole(sale, 'shiftNumber'),
        soldAt: text(sale, 'soldAt'),
        // A receipt without a number has none to be told.
        receiptNumbers: numbers.filter((number) => number !== null).map(Number).toSorted((one, other) => one - other),
        quantity: amount(sale, 'quantity'),
        sum: amount(sale, 'sum'),
        cost: amountOrNull(sale, 'cost'),
      };
    });
    return { count: whole(body, 'count'), sales };
  }

  sendTarget(body: unknown, user: Pick<Named, 'id'> | undefined): Promise<StatusAnswer> {
    return this.#api.post(TARGETS, body, user);
  }

  /** The entries about targets of this venue, the newest first. */
  async targetEntries(venue: Pick<Named, 'id'>): Promise<Mapping[]> {
    const entries = (await this.#api.wholeAuditLog()).filter(({ action }) => action === TARGET_RECORDED);
    return entries.filter((entry) => mappingOf(entry['venue'])['id'] === venue.id);
  }
}

export function dayAddress(venueId: string, day: string): string {
  return `/api/venues/${venueId}/days/${day}`;
}
