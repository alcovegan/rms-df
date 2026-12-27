import { mappingOf, parseObjects } from './json.js';
import { parseUtcTime, type StatusAnswer } from './status-api.js';
import { type Named, type StockApi, text } from './stock-api.js';

/** When an item was opened and counted last in one warehouse. Both are ISO 8601 in UTC. */
export interface CountedItem {
  readonly stockItemId: string;
  readonly openedAt: string | null;
  readonly lastCountedAt: string | null;
}

export function countedItemsAddress({ id }: Pick<Named, 'id'>): string {
  return `/api/warehouses/${id}/counted-items`;
}

const FIELDS = ['lastCountedAt', 'openedAt', 'stockItemId'];

/** What the server says: its own time, and the items by their ids. */
export interface CountedItems {
  /** Milliseconds, by the clock of the database. */
  readonly now: number;
  readonly items: readonly CountedItem[];
}

/** Throws if there is anything else in the answer: whoever counts next must not learn a figure. */
export function countedItemsOf({ status, body }: StatusAnswer): CountedItems {
  const { items, now, ...more } = mappingOf(body);
  if (status !== 200 || Object.keys(more).length > 0) throw new Error(`Expected only "now" and "items", got ${status}: ${JSON.stringify(body)}`);
  const read = parseObjects(JSON.stringify(items ?? null)).map((source): CountedItem => {
    const names = Object.keys(source).toSorted();
    if (names.join() !== FIELDS.join()) throw new Error(`Expected ${FIELDS.join(', ')}, got ${names.join(', ')}`);
    const momentOf = (name: string) => (source[name] === null ? null : new Date(text(source, name)).toISOString());
    return { stockItemId: text(source, 'stockItemId'), openedAt: momentOf('openedAt'), lastCountedAt: momentOf('lastCountedAt') };
  });
  return { now: parseUtcTime(now), items: read.toSorted((one, other) => (one.stockItemId < other.stockItemId ? -1 : 1)) };
}

export async function askCountedItems(api: StockApi, warehouse: Pick<Named, 'id'>): Promise<readonly CountedItem[]> {
  return countedItemsOf(await api.ask(countedItemsAddress(warehouse))).items;
}

/** `countedAfter` of every item in the answer to a receipt. Undefined: the row does not have the field at all. */
export function countedAfterOf({ body }: StatusAnswer): Record<string, string | null | undefined> {
  const rows = parseObjects(JSON.stringify(mappingOf(body)['items'] ?? null));
  return Object.fromEntries(
    rows.map((row) => {
      const { countedAfter } = row;
      return [text(row, 'stockItemId'), typeof countedAfter === 'string' ? new Date(countedAfter).toISOString() : (countedAfter as null | undefined)];
    }),
  );
}
