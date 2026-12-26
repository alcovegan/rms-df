import { randomUUID } from 'node:crypto';

import type { ExactDifference } from './exact-stock.js';
import { type Mapping, mappingOf, parseObjects } from './json.js';
import type { StatusAnswer } from './status-api.js';
import { amount, itemsOf, minutesAgo, type Named, type StockApi, type StockRow, text } from './stock-api.js';

export const STOCK_COUNTS = '/api/stock-counts';

export interface CountedLine {
  readonly stockItemId: string;
  readonly quantity: string;
}
export interface CountBody {
  readonly id: string;
  readonly warehouseId: string;
  readonly happenedAt: string;
  readonly lines: readonly CountedLine[];
}

/** An item in the answer to a count: its stock after it, and what the books had said. */
export type CountedRow = StockRow & ExactDifference;

export interface ShownCountLine extends ExactDifference {
  readonly lineNumber: number;
  readonly stockItemId: string;
  readonly name: string;
  readonly unit: string;
  readonly kind: string;
  readonly counted: string;
  /** The figures of the first answer. The others are those of now. */
  readonly atRecording: ExactDifference;
}
export interface ShownCount {
  readonly id: string;
  readonly warehouseId: string;
  readonly warehouseName: string;
  readonly happenedAt: string;
  readonly userName: string;
  /** By their numbers. */
  readonly lines: readonly ShownCountLine[];
  readonly shortageCost: string;
  readonly surplusCost: string;
}

export function readDifference(source: Mapping): ExactDifference {
  return {
    bookQuantity: amount(source, 'bookQuantity'),
    quantityDifference: amount(source, 'quantityDifference'),
    costDifference: amount(source, 'costDifference'),
  };
}

function objects(source: Mapping, name: string): Mapping[] {
  return parseObjects(JSON.stringify(source[name] ?? null));
}

/** The items in the answer to a count, in the order of the answer. */
export function countedRowsOf(answer: StatusAnswer): CountedRow[] {
  const differences = objects(mappingOf(answer.body), 'items').map(readDifference);
  return itemsOf(answer).map((row, index) => {
    const difference = differences[index];
    if (!difference) throw new Error('Every item has its difference');
    return { ...row, ...difference };
  });
}

export function counted(item: Named, quantity: string): CountedLine {
  return { stockItemId: item.id, quantity };
}

/** A count of a minute ago with a new id, unless told otherwise. */
export function countOf(warehouse: Named, lines: readonly CountedLine[], changes: Partial<CountBody> = {}): CountBody {
  return { id: randomUUID(), warehouseId: warehouse.id, happenedAt: minutesAgo(1), lines, ...changes };
}

/** Addresses of ticket 09 of one system. */
export class CountsApi {
  readonly #api: StockApi;

  constructor(api: StockApi) {
    this.#api = api;
  }

  /** Sends anything as a count, also what must be refused. */
  send(body: unknown, user: Pick<Named, 'id'> | undefined): Promise<StatusAnswer> {
    return this.#api.post(STOCK_COUNTS, body, user);
  }

  /** What there is to be counted, exactly as the server says it: whatever else is in it must be seen. */
  sheet(warehouse: Pick<Named, 'id'>): Promise<StatusAnswer> {
    return this.#api.ask(sheetAddress(warehouse));
  }

  ask(id: string): Promise<StatusAnswer> {
    return this.#api.ask(`${STOCK_COUNTS}/${id}`);
  }

  async show(id: string): Promise<ShownCount> {
    const { status, body } = await this.ask(id);
    if (status !== 200) throw new Error(`Expected the count ${id}, got ${status}: ${JSON.stringify(body)}`);
    const source = mappingOf(body);
    const lines = objects(source, 'lines').map((line) => ({
      lineNumber: Number(line['lineNumber']),
      stockItemId: text(line, 'stockItemId'),
      name: text(line, 'name'),
      unit: text(line, 'unit'),
      kind: text(line, 'kind'),
      counted: amount(line, 'counted'),
      ...readDifference(line),
      atRecording: readDifference(mappingOf(line['atRecording'])),
    }));
    return {
      id: text(source, 'id'),
      warehouseId: text(source, 'warehouseId'),
      warehouseName: text(source, 'warehouseName'),
      happenedAt: text(source, 'happenedAt'),
      userName: text(source, 'userName'),
      lines: lines.toSorted((one, other) => one.lineNumber - other.lineNumber),
      shortageCost: amount(source, 'shortageCost'),
      surplusCost: amount(source, 'surplusCost'),
    };
  }
}

export function sheetAddress(warehouse: Pick<Named, 'id'>): string {
  return `/api/warehouses/${warehouse.id}/count-sheet`;
}
