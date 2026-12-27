import { mappingOf, parseObjects } from './json.js';
import type { StatusAnswer } from './status-api.js';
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

/** By the id of the item. Throws if there is anything else in the answer: whoever counts next must not learn a figure. */
export function countedItemsOf({ status, body }: StatusAnswer): CountedItem[] {
  const { items, ...more } = mappingOf(body);
  if (status !== 200 || Object.keys(more).length > 0) throw new Error(`Expected only "items", got ${status}: ${JSON.stringify(body)}`);
  const read = parseObjects(JSON.stringify(items ?? null)).map((source): CountedItem => {
    const names = Object.keys(source).toSorted();
    if (names.join() !== FIELDS.join()) throw new Error(`Expected ${FIELDS.join(', ')}, got ${names.join(', ')}`);
    const momentOf = (name: string) => (source[name] === null ? null : new Date(text(source, name)).toISOString());
    return { stockItemId: text(source, 'stockItemId'), openedAt: momentOf('openedAt'), lastCountedAt: momentOf('lastCountedAt') };
  });
  return read.toSorted((one, other) => (one.stockItemId < other.stockItemId ? -1 : 1));
}

export async function askCountedItems(api: StockApi, warehouse: Pick<Named, 'id'>): Promise<CountedItem[]> {
  return countedItemsOf(await api.ask(countedItemsAddress(warehouse)));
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
