import { randomUUID } from 'node:crypto';

import { mappingOf, type Mapping } from './json.js';
import { has, moment, objects, textOrNull } from './shortages-api.js';
import type { StatusAnswer } from './status-api.js';
import { amount, type Named, PRICE_RISE_REVIEWED, type StockApi, text } from './stock-api.js';

export const TO_DEAL_WITH = '/api/to-deal-with';
export const PRICE_RISE_REVIEWS = '/api/price-rise-reviews';

/** Goods that have become dearer in a warehouse. Prices and money are the very text of the server: a review sends the price back as it is. */
export interface ShownRise {
  readonly warehouseId: string;
  readonly warehouseName: string;
  /** Null for a warehouse of the whole group. */
  readonly venueName: string | null;
  readonly stockItemId: string;
  readonly name: string;
  readonly unit: string;
  readonly earlierPrice: string;
  readonly price: string;
  readonly extraCost: string;
  readonly percent: string;
  /** The moment of the receipt that it began with. */
  readonly since: string;
  /** How many receipts belong to it. */
  readonly receipts: number;
  readonly lastReceiptId: string;
  readonly supplierName: string | null;
}
export interface ShownBelowZero {
  readonly warehouseId: string;
  readonly warehouseName: string;
  readonly venueName: string | null;
  readonly stockItemId: string;
  readonly name: string;
  readonly unit: string;
  readonly kind: string;
  /** Below zero. */
  readonly quantity: string;
  readonly since: string | null;
}
export interface UnknownDish {
  readonly dishCode: string;
  readonly dishName: string;
  readonly quantity: string;
  readonly sum: string;
}
/** What one point of sale has sold that RMS does not know. */
export interface ShownUnknownDishes {
  readonly pointOfSaleName: string | null;
  readonly venueId: string | null;
  readonly venueName: string | null;
  readonly dishes: readonly UnknownDish[];
  readonly sum: string;
  readonly lastDay: string;
}
export interface ToDealWith {
  readonly priceRises: readonly ShownRise[];
  readonly belowZero: readonly ShownBelowZero[];
  readonly unknownDishes: readonly ShownUnknownDishes[];
}

export interface ReviewedRise {
  readonly warehouseId: string;
  readonly stockItemId: string;
  readonly lastReceiptId: string;
  readonly price: string;
  /** What the person has seen. The page always sends it, the server gets along without it. */
  readonly extraCost?: string;
}
export interface RiseReviewBody {
  readonly id: string;
  readonly priceRises: readonly ReviewedRise[];
}

const EXACT_NUMBER = /^-?\d+(\.\d+)?$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MOST_PLACES_OF_PERCENT = 1;

function exact(source: Mapping, name: string): string {
  const value = text(source, name);
  if (!EXACT_NUMBER.test(value)) throw new Error(`Expected an exact decimal number as text in "${name}", got "${value}"`);
  return value;
}

function readPlace(source: Mapping) {
  return { warehouseId: text(source, 'warehouseId'), warehouseName: text(source, 'warehouseName'), venueName: textOrNull(source, 'venueName') };
}

function readRise(source: Mapping): ShownRise {
  const receipts = has(source, 'receipts');
  if (typeof receipts !== 'number' || !Number.isInteger(receipts)) throw new Error(`Expected a number of receipts in ${JSON.stringify(source)}`);
  const percent = exact(source, 'percent');
  if ((percent.split('.')[1] ?? '').length > MOST_PLACES_OF_PERCENT) throw new Error(`Expected one place at most in the percentage, got ${percent}`);
  return {
    ...readPlace(source),
    stockItemId: text(source, 'stockItemId'),
    name: text(source, 'name'),
    unit: text(source, 'unit'),
    earlierPrice: exact(source, 'earlierPrice'),
    price: exact(source, 'price'),
    extraCost: exact(source, 'extraCost'),
    percent,
    since: moment(source, 'since'),
    receipts,
    lastReceiptId: text(source, 'lastReceiptId'),
    supplierName: textOrNull(source, 'supplierName'),
  };
}

/** Nobody has written it down, so nobody may say that it is lost. */
function expectNoMoney(source: Mapping): void {
  const money = Object.keys(source).filter((name) => /cost|sum|price|money|worth/i.test(name));
  if (money.length > 0) throw new Error(`What is below zero has no money: ${money.join(', ')}`);
}

function readBelowZero(source: Mapping): ShownBelowZero {
  expectNoMoney(source);
  return {
    ...readPlace(source),
    stockItemId: text(source, 'stockItemId'),
    name: text(source, 'name'),
    unit: text(source, 'unit'),
    kind: text(source, 'kind'),
    quantity: amount(source, 'quantity'),
    since: has(source, 'since') === null ? null : moment(source, 'since'),
  };
}

function readUnknownDishes(source: Mapping): ShownUnknownDishes {
  const lastDay = text(source, 'lastDay');
  if (!DAY.test(lastDay)) throw new Error(`Expected a day, got ${lastDay}`);
  return {
    pointOfSaleName: textOrNull(source, 'pointOfSaleName'),
    venueId: textOrNull(source, 'venueId'),
    venueName: textOrNull(source, 'venueName'),
    dishes: objects(source, 'dishes').map((dish) => ({ dishCode: text(dish, 'dishCode'), dishName: text(dish, 'dishName'), quantity: amount(dish, 'quantity'), sum: amount(dish, 'sum') })),
    sum: amount(source, 'sum'),
    lastDay,
  };
}

export function readToDealWith(answer: StatusAnswer): ToDealWith {
  if (answer.status !== 200) throw new Error(`Expected what there is to deal with, got ${answer.status}: ${JSON.stringify(answer.body)}`);
  const source = mappingOf(answer.body);
  return {
    priceRises: objects(source, 'priceRises').map(readRise),
    belowZero: objects(source, 'belowZero').map(readBelowZero),
    unknownDishes: objects(source, 'unknownDishes').map(readUnknownDishes),
  };
}

/** What the page sends about these rises. */
export function riseReviewOf(rises: readonly ReviewedRise[], id: string = randomUUID()): RiseReviewBody {
  return { id, priceRises: rises.map(({ warehouseId, stockItemId, lastReceiptId, price, extraCost }) => ({ warehouseId, stockItemId, lastReceiptId, price, ...(extraCost !== undefined && { extraCost }) })) };
}

/** The same without the money, as it was sent before anybody asked for it. */
export function withoutExtraCost({ id, priceRises }: RiseReviewBody): RiseReviewBody {
  return { id, priceRises: priceRises.map(({ extraCost: _extraCost, ...rise }) => rise) };
}

/** Addresses of ticket 15 of one system. */
export class ToDealWithApi {
  readonly #api: StockApi;

  constructor(api: StockApi) {
    this.#api = api;
  }

  ask(): Promise<StatusAnswer> {
    return this.#api.ask(TO_DEAL_WITH);
  }

  async toDealWith(): Promise<ToDealWith> {
    return readToDealWith(await this.ask());
  }

  /** Sends anything as a review, also what must be refused. */
  send(body: unknown, user: Pick<Named, 'id'> | undefined): Promise<StatusAnswer> {
    return this.#api.post(PRICE_RISE_REVIEWS, body, user);
  }

  /** The entries about reviews that name one of these items, the newest first. */
  async entriesAbout(...items: readonly Pick<Named, 'id'>[]): Promise<Mapping[]> {
    const ids = new Set(items.map(({ id }) => id));
    const entries = (await this.#api.wholeAuditLog()).filter(({ action }) => action === PRICE_RISE_REVIEWED);
    return entries.filter((entry) => objects(entry, 'lines').some(({ stockItemId }) => ids.has(String(stockItemId))));
  }
}
