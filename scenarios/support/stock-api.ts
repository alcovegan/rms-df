import { randomUUID } from 'node:crypto';

import type { PricedQuantity } from './exact-stock.js';
import { type Mapping, mappingOf, parseObjects } from './json.js';
import { actorHeaders, readerHeaders } from './sessions.js';
import { requestStatus, type StatusAnswer } from './status-api.js';
import { plainAmount } from './training-shifts.js';

export type DocumentKind = 'goods_receipt' | 'stocktake';
export const DOCUMENT_PATHS: Readonly<Record<DocumentKind, string>> = {
  goods_receipt: '/api/goods-receipts',
  stocktake: '/api/stocktakes',
};

export interface Named {
  readonly id: string;
  readonly name: string;
}
export interface User extends Named {
  readonly position: string;
}
export interface StockItem extends Named {
  readonly unit: string;
}

export interface DocumentLine extends PricedQuantity {
  readonly stockItemId: string;
}
export interface DocumentBody {
  readonly id: string;
  readonly warehouseId: string;
  readonly happenedAt: string;
  readonly lines: readonly DocumentLine[];
}

/** One item of the stock. Numbers without zeros at the end, so that `353.10` and `353.1` are the same. */
export interface StockRow {
  readonly stockItemId: string;
  readonly name: string;
  readonly unit: string;
  readonly quantity: string;
  readonly cost: string;
  readonly averagePrice: string | null;
}

export interface AuditLine {
  readonly name: string;
  readonly unit: string;
  readonly quantity: string;
  /** Not there in the entries of a cooking and of a count: nobody has written any prices. */
  readonly price?: string;
}
export interface AuditEntry {
  readonly id: string;
  readonly at: string;
  readonly userName: string;
  readonly action: string;
  readonly documentId: string;
  readonly happenedAt: string;
  readonly warehouseName: string;
  readonly lines: readonly AuditLine[];
}

export function text(source: Mapping, name: string): string {
  const value = source[name];
  // Also for numbers: as numbers of JSON they would have lost their exact value.
  if (typeof value !== 'string') throw new Error(`Expected a text in "${name}" of ${JSON.stringify(source)}`);
  return value;
}

export function amount(source: Mapping, name: string): string {
  return plainAmount(text(source, name));
}

export function list(answer: StatusAnswer, name: string): Mapping[] {
  if (answer.status !== 200) throw new Error(`Expected "${name}", got ${answer.status}: ${JSON.stringify(answer.body)}`);
  return parseObjects(JSON.stringify(mappingOf(answer.body)[name] ?? null));
}

function readRow(source: Mapping): StockRow {
  return {
    stockItemId: text(source, 'stockItemId'),
    name: text(source, 'name'),
    unit: text(source, 'unit'),
    quantity: amount(source, 'quantity'),
    cost: amount(source, 'cost'),
    averagePrice: source['averagePrice'] === null ? null : amount(source, 'averagePrice'),
  };
}

/** The items in the answer to a recorded document. */
export function itemsOf(answer: StatusAnswer): StockRow[] {
  return parseObjects(JSON.stringify(mappingOf(answer.body)['items'] ?? null)).map(readRow);
}

export function minutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

/** A document of a minute ago with a new id, unless told otherwise. */
export function documentOf(
  warehouse: Named,
  lines: readonly DocumentLine[],
  changes: Partial<DocumentBody> = {},
): DocumentBody {
  return { id: randomUUID(), warehouseId: warehouse.id, happenedAt: minutesAgo(1), lines, ...changes };
}

export function documentLine(item: Named, quantity: string, price: string): DocumentLine {
  return { stockItemId: item.id, quantity, price };
}

/** They are not about a document, see `kitchen-api.ts`, `sales-api.ts`, `purchases-api.ts`, `morning-api.ts`, `shortages-api.ts` and `to-deal-with-api.ts`. */
export const RECIPE_RECORDED = 'recipe_recorded';
export const SHIFT_CORRECTED = 'shift_corrected';
export const AGREED_PRICE_RECORDED = 'agreed_price_recorded';
export const PURCHASE_ORDER_RECORDED = 'purchase_order_recorded';
export const TARGET_RECORDED = 'food_cost_target_recorded';
export const SHORTAGE_REVIEWED = 'shortage_reviewed';
export const PRICE_RISE_REVIEWED = 'price_rise_reviewed';
const WITHOUT_DOCUMENT: readonly unknown[] = [RECIPE_RECORDED, SHIFT_CORRECTED, AGREED_PRICE_RECORDED, PURCHASE_ORDER_RECORDED, TARGET_RECORDED, SHORTAGE_REVIEWED, PRICE_RISE_REVIEWED, 'structure_added', 'structure_changed'];
/** They are about the structure of the group, see `structure-api.ts`. */
export const STRUCTURE_ADDED = 'structure_added';
export const STRUCTURE_CHANGED = 'structure_changed';
export const STOCK_COUNT_RECORDED = 'stock_count_recorded';
const WITHOUT_PRICES: readonly string[] = ['cooking_recorded', STOCK_COUNT_RECORDED];

function readAuditLine(line: Mapping, action: string): AuditLine {
  const facts = { name: text(line, 'name'), unit: text(line, 'unit'), quantity: amount(line, 'quantity') };
  return WITHOUT_PRICES.includes(action) ? facts : { ...facts, price: amount(line, 'price') };
}

/** Addresses of ticket 05 of one system. */
export class StockApi {
  readonly #origin: string;
  readonly #headers: Readonly<Record<string, string>>;

  /** @param headers Go with every request, for example the common password of staging. */
  constructor(serverPort: number, headers: Readonly<Record<string, string>> = {}) {
    this.#origin = `http://127.0.0.1:${serverPort}`;
    this.#headers = headers;
  }

  /** Whatever the server says, also a refusal. */
  async ask(path: string): Promise<StatusAnswer> {
    const headers = { ...this.#headers, ...(await readerHeaders(this.#origin)) };
    return requestStatus(`${this.#origin}${path}`, { headers });
  }

  async users(): Promise<User[]> {
    return list(await this.ask('/api/users'), 'users').map((source) => ({
      id: text(source, 'id'),
      name: text(source, 'name'),
      position: text(source, 'position'),
    }));
  }

  async warehouses(): Promise<Named[]> {
    return list(await this.ask('/api/warehouses'), 'warehouses').map((source) => ({
      id: text(source, 'id'),
      name: text(source, 'name'),
    }));
  }

  async stockItems(): Promise<StockItem[]> {
    return list(await this.ask('/api/stock-items'), 'stockItems').map((source) => ({
      id: text(source, 'id'),
      name: text(source, 'name'),
      unit: text(source, 'unit'),
    }));
  }

  async stock(warehouse: Named): Promise<StockRow[]> {
    return list(await this.ask(`/api/warehouses/${warehouse.id}/stock`), 'items').map(readRow);
  }

  /** All entries as the server gives them. */
  async wholeAuditLog(): Promise<Mapping[]> {
    return list(await this.ask('/api/audit-log'), 'entries');
  }

  /** The entries about documents. */
  async auditLog(): Promise<AuditEntry[]> {
    const entries = (await this.wholeAuditLog()).filter(({ action }) => !WITHOUT_DOCUMENT.includes(action));
    return entries.map((source) => ({
      id: text(source, 'id'),
      at: text(source, 'at'),
      userName: text(source, 'userName'),
      action: text(source, 'action'),
      documentId: text(source, 'documentId'),
      happenedAt: text(source, 'happenedAt'),
      warehouseName: text(source, 'warehouseName'),
      lines: parseObjects(JSON.stringify(source['lines'] ?? null)).map((line) => readAuditLine(line, text(source, 'action'))),
    }));
  }

  /** Sends anything as a document, also what must be refused. Without a user there is neither cookie nor header. */
  send(kind: DocumentKind, body: unknown, user: Pick<Named, 'id'> | undefined): Promise<StatusAnswer> {
    return this.post(DOCUMENT_PATHS[kind], body, user);
  }

  async post(path: string, body: unknown, user: Pick<Named, 'id'> | undefined): Promise<StatusAnswer> {
    const own = await actorHeaders(this.#origin, user);
    return requestStatus(`${this.#origin}${path}`, {
      method: 'POST',
      headers: { ...this.#headers, 'content-type': 'application/json', ...own },
      body: JSON.stringify(body),
    });
  }
}
