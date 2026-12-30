import { randomUUID } from 'node:crypto';

import { type Mapping, mappingOf, parseObjects } from './json.js';
import type { StatusAnswer } from './status-api.js';
import { amount, type Named, SHORTAGE_REVIEWED, type StockApi, text } from './stock-api.js';

export const SHORTAGES = '/api/shortages';
export const SHORTAGE_REVIEWS = '/api/shortage-reviews';

export interface Since {
  readonly at: string;
  /** Nobody has counted the item before, so it is the moment of its first document. */
  readonly isFirst: boolean;
}
/** Of the run before a shortage or after it. */
export interface NeighbouringSurplus {
  readonly quantity: string;
  readonly at: string;
}
export interface ReviewedBefore {
  readonly quantity: string;
  readonly userName: string;
  readonly at: string;
}
/** An item of which something is missing in a warehouse. Numbers without zeros at the end. */
export interface ShownShortage {
  /** The last count of the run. */
  readonly countId: string;
  readonly stockItemId: string;
  readonly name: string;
  readonly unit: string;
  readonly kind: string;
  readonly quantity: string;
  readonly cost: string;
  readonly countedAt: string;
  readonly userName: string;
  readonly since: Since;
  readonly previousSurplus: NeighbouringSurplus | null;
  readonly nextSurplus: NeighbouringSurplus | null;
  /** How many counts the run has. */
  readonly countsTogether: number;
  readonly reviewedBefore: ReviewedBefore | null;
}
export interface WarehouseShortages {
  readonly warehouseId: string;
  readonly warehouseName: string;
  readonly venueName: string | null;
  readonly cost: string;
  readonly items: readonly ShownShortage[];
}
export interface Shortages {
  readonly cost: string;
  readonly lastCountAt: string | null;
  readonly warehouses: readonly WarehouseShortages[];
}

export interface ReviewedShortage {
  readonly countId: string;
  readonly stockItemId: string;
  readonly quantity: string;
}
export interface ReviewBody {
  readonly id: string;
  readonly shortages: readonly ReviewedShortage[];
}

/** The value of a field that has to be there, also if it is null. */
export function has(source: Mapping, name: string): unknown {
  if (!(name in source)) throw new Error(`Expected "${name}" in ${JSON.stringify(source)}`);
  return source[name];
}

export function textOrNull(source: Mapping, name: string): string | null {
  return has(source, name) === null ? null : text(source, name);
}

function partOrNull<T>(source: Mapping, name: string, read: (part: Mapping) => T): T | null {
  return has(source, name) === null ? null : read(mappingOf(source[name]));
}

export function objects(source: Mapping, name: string): Mapping[] {
  return parseObjects(JSON.stringify(source[name] ?? null));
}

/** The server writes every moment in UTC. */
export function moment(source: Mapping, name: string): string {
  const value = text(source, name);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(value)) throw new Error(`Expected a moment in UTC in "${name}", got ${value}`);
  return new Date(value).toISOString();
}

function readSince(source: Mapping): Since {
  const isFirst = has(source, 'isFirst');
  if (typeof isFirst !== 'boolean') throw new Error(`Expected a yes or no in "isFirst" of ${JSON.stringify(source)}`);
  return { at: moment(source, 'at'), isFirst };
}

function readSurplus(part: Mapping): NeighbouringSurplus {
  return { quantity: amount(part, 'quantity'), at: moment(part, 'at') };
}

function readShortage(source: Mapping): ShownShortage {
  const countsTogether = has(source, 'countsTogether');
  if (typeof countsTogether !== 'number' || !Number.isInteger(countsTogether)) throw new Error(`Expected a number of counts in ${JSON.stringify(source)}`);
  return {
    countId: text(source, 'countId'),
    stockItemId: text(source, 'stockItemId'),
    name: text(source, 'name'),
    unit: text(source, 'unit'),
    kind: text(source, 'kind'),
    quantity: amount(source, 'quantity'),
    cost: amount(source, 'cost'),
    countedAt: moment(source, 'countedAt'),
    userName: text(source, 'userName'),
    since: readSince(mappingOf(has(source, 'since'))),
    previousSurplus: partOrNull(source, 'previousSurplus', readSurplus),
    nextSurplus: partOrNull(source, 'nextSurplus', readSurplus),
    countsTogether,
    reviewedBefore: partOrNull(source, 'reviewedBefore', (part) => ({ quantity: amount(part, 'quantity'), userName: text(part, 'userName'), at: moment(part, 'at') })),
  };
}

export function readShortages(answer: StatusAnswer): Shortages {
  if (answer.status !== 200) throw new Error(`Expected the shortages, got ${answer.status}: ${JSON.stringify(answer.body)}`);
  const source = mappingOf(answer.body);
  return {
    cost: amount(source, 'cost'),
    lastCountAt: has(source, 'lastCountAt') === null ? null : moment(source, 'lastCountAt'),
    warehouses: objects(source, 'warehouses').map((warehouse) => ({
      warehouseId: text(warehouse, 'warehouseId'),
      warehouseName: text(warehouse, 'warehouseName'),
      venueName: textOrNull(warehouse, 'venueName'),
      cost: amount(warehouse, 'cost'),
      items: objects(warehouse, 'items').map(readShortage),
    })),
  };
}

/** What the page sends about these shortages. */
export function reviewOf(shortages: readonly ReviewedShortage[], id: string = randomUUID()): ReviewBody {
  return { id, shortages: shortages.map(({ countId, stockItemId, quantity }) => ({ countId, stockItemId, quantity })) };
}

/** Addresses of ticket 11 of one system. */
export class ShortagesApi {
  readonly #api: StockApi;

  constructor(api: StockApi) {
    this.#api = api;
  }

  ask(): Promise<StatusAnswer> {
    return this.#api.ask(SHORTAGES);
  }

  async shortages(): Promise<Shortages> {
    return readShortages(await this.ask());
  }

  /** What is missing in one warehouse. Undefined: nothing. */
  async of(warehouse: Pick<Named, 'id'>): Promise<WarehouseShortages | undefined> {
    const found = (await this.shortages()).warehouses.filter(({ warehouseId }) => warehouseId === warehouse.id);
    if (found.length > 1) throw new Error('A warehouse stands in the answer once');
    return found[0];
  }

  /** Sends anything as a review, also what must be refused. */
  send(body: unknown, user: Pick<Named, 'id'> | undefined): Promise<StatusAnswer> {
    return this.#api.post(SHORTAGE_REVIEWS, body, user);
  }

  /** The entries about reviews that name one of these items, the newest first. */
  async entriesAbout(...items: readonly Pick<Named, 'id'>[]): Promise<Mapping[]> {
    const ids = new Set(items.map(({ id }) => id));
    const entries = (await this.#api.wholeAuditLog()).filter(({ action }) => action === SHORTAGE_REVIEWED);
    return entries.filter((entry) => objects(entry, 'lines').some(({ stockItemId }) => ids.has(String(stockItemId))));
  }
}
