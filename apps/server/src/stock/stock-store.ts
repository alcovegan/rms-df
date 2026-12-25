import { asc, desc, eq, lt } from 'drizzle-orm';

import type { Database } from '../database/database.ts';
import {
  type AuditedDocument,
  type AuditedRecipe,
  auditLog,
  type DocumentAction,
  stockBalances,
  stockItems,
  users,
  venues,
  warehouses,
} from '../database/schema.ts';
import { describeBalance, type NamedItem, type StockRow } from './balances.ts';

/** What the API shows at once. */
export const SHOWN_ENTRIES = 100;

export interface Warehouse {
  readonly id: string;
  readonly name: string;
  /** Null for a warehouse of the whole group. */
  readonly venueName: string | null;
}

interface EntryFacts {
  readonly id: string;
  /** When it was recorded, ISO 8601 in UTC. */
  readonly at: string;
  readonly userName: string;
}

export interface DocumentEntry extends EntryFacts, AuditedDocument {
  readonly action: DocumentAction;
  readonly documentId: string;
}

/** A recipe is not a document: it belongs to no warehouse and to no moment. */
export interface RecipeEntry extends EntryFacts, AuditedRecipe {
  readonly action: 'recipe_recorded';
}

export type AuditEntry = DocumentEntry | RecipeEntry;

function describeEntry({ id, at, action, documentId, content }: typeof auditLog.$inferSelect, userName: string): AuditEntry {
  const facts: EntryFacts = { id, at: at.toISOString(), userName };
  if (action === 'recipe_recorded' && 'validFrom' in content) return { ...content, ...facts, action };
  if (action !== 'recipe_recorded' && documentId !== null && 'happenedAt' in content) return { ...content, ...facts, action, documentId };
  throw new Error(`The entry ${id} of the audit log does not fit its action`);
}

/** Everything about the stock that is only read. */
export interface StockReader {
  readonly readWarehouses: () => Promise<Warehouse[]>;
  readonly readStockItems: () => Promise<NamedItem[]>;
  /** Undefined if there is no such warehouse. */
  readonly readStock: (warehouseId: string) => Promise<StockRow[] | undefined>;
  /**
   * The newest first, of all entries or of those before the given one. One more than is shown, if there is one: so it is
   * known whether there are older ones. Undefined if nobody knows the given entry.
   */
  readonly readAuditLog: (before?: string) => Promise<AuditEntry[] | undefined>;
}

export function createStockReader({ api }: Pick<Database, 'api'>): StockReader {
  return {
    readWarehouses: () =>
      api
        .select({ id: warehouses.id, name: warehouses.name, venueName: venues.name })
        .from(warehouses)
        .leftJoin(venues, eq(venues.id, warehouses.venueId))
        .orderBy(asc(warehouses.name), asc(warehouses.id)),

    readStockItems: () => api.select().from(stockItems).orderBy(asc(stockItems.name), asc(stockItems.id)),

    async readStock(warehouseId) {
      const [[warehouse], rows] = await Promise.all([
        api.select({ id: warehouses.id }).from(warehouses).where(eq(warehouses.id, warehouseId)),
        api
          .select({ item: stockItems, balance: stockBalances })
          .from(stockBalances)
          .innerJoin(stockItems, eq(stockItems.id, stockBalances.stockItemId))
          .where(eq(stockBalances.warehouseId, warehouseId))
          .orderBy(asc(stockItems.name), asc(stockItems.id)),
      ]);
      return warehouse && rows.map(({ item, balance }) => describeBalance(item, balance));
    },

    async readAuditLog(before) {
      const [cursor] = before === undefined ? [] : await api.select({ entryOrder: auditLog.entryOrder }).from(auditLog).where(eq(auditLog.id, before));
      if (before !== undefined && !cursor) return undefined;
      const rows = await api
        .select({ entry: auditLog, userName: users.name })
        .from(auditLog)
        .innerJoin(users, eq(users.id, auditLog.userId))
        .where(cursor && lt(auditLog.entryOrder, cursor.entryOrder))
        .orderBy(desc(auditLog.entryOrder))
        .limit(SHOWN_ENTRIES + 1);
      return rows.map(({ entry, userName }) => describeEntry(entry, userName));
    },
  };
}
