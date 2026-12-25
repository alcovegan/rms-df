import { asc, desc, eq, lt } from 'drizzle-orm';

import type { Database } from '../database/database.ts';
import {
  type AuditedDocument,
  type AuditedRecipe,
  type AuditedShift,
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
}

interface AuthoredFacts extends EntryFacts {
  readonly userName: string;
}

export interface DocumentEntry extends AuthoredFacts, AuditedDocument {
  readonly action: DocumentAction;
  readonly documentId: string;
}

/** A recipe is not a document: it belongs to no warehouse and to no moment. */
export interface RecipeEntry extends AuthoredFacts, AuditedRecipe {
  readonly action: 'recipe_recorded';
}

/** The till has changed a shift that was closed: no person has done it. */
export interface ShiftEntry extends EntryFacts, Omit<AuditedShift, 'lines'> {
  readonly action: 'shift_corrected';
  readonly userName: null;
  readonly lines: never[];
}

export type AuditEntry = DocumentEntry | RecipeEntry | ShiftEntry;

function describeEntry({ id, at, action, documentId, content }: typeof auditLog.$inferSelect, userName: string | null): AuditEntry {
  const facts: EntryFacts = { id, at: at.toISOString() };
  if (action === 'shift_corrected' && 'shift' in content) return { ...content, ...facts, action, userName: null, lines: [] };
  if (userName !== null && action === 'recipe_recorded' && 'validFrom' in content) return { ...content, ...facts, action, userName };
  const isDocument = action !== 'recipe_recorded' && action !== 'shift_corrected';
  if (userName !== null && isDocument && documentId !== null && 'happenedAt' in content) return { ...content, ...facts, action, documentId, userName };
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
        .leftJoin(users, eq(users.id, auditLog.userId))
        .where(cursor && lt(auditLog.entryOrder, cursor.entryOrder))
        .orderBy(desc(auditLog.entryOrder))
        .limit(SHOWN_ENTRIES + 1);
      return rows.map(({ entry, userName }) => describeEntry(entry, userName));
    },
  };
}
