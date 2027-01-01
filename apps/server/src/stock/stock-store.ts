import { asc, desc, eq, lt } from 'drizzle-orm';

import type { Database } from '../database/database.ts';
import {
  type AuditedAddition,
  type AuditedAgreedPrice,
  type AuditedChange,
  type AuditedDocument,
  type AuditedFoodCostTarget,
  type AuditedInvitation,
  type AuditedOrder,
  type AuditedPassword,
  type AuditedPerson,
  type AuditedPersonChange,
  type AuditedPriceRiseReview,
  type AuditedRecipe,
  type AuditedShift,
  type AuditedShortageReview,
  auditLog,
  DOCUMENT_ACTIONS,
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

/** Neither an agreed price nor an order touches the stock, so they are no documents either. */
export interface AgreedPriceEntry extends AuthoredFacts, Omit<AuditedAgreedPrice, 'lines'> {
  readonly action: 'agreed_price_recorded';
  readonly lines: never[];
}

export interface OrderEntry extends AuthoredFacts, AuditedOrder {
  readonly action: 'purchase_order_recorded';
}

export interface FoodCostTargetEntry extends AuthoredFacts, Omit<AuditedFoodCostTarget, 'lines'> {
  readonly action: 'food_cost_target_recorded';
  readonly lines: never[];
}

/** Changes neither the stock nor its money. */
export interface ShortageReviewEntry extends AuthoredFacts, AuditedShortageReview {
  readonly action: 'shortage_reviewed';
}

/** Changes neither prices nor the stock. */
export interface PriceRiseReviewEntry extends AuthoredFacts, AuditedPriceRiseReview {
  readonly action: 'price_rise_reviewed';
}

/** Names as they were at that moment. */
export interface AdditionEntry extends AuthoredFacts, Omit<AuditedAddition, 'lines'> {
  readonly action: 'structure_added';
  readonly lines: never[];
}

export interface ChangeEntry extends AuthoredFacts, Omit<AuditedChange, 'lines'> {
  readonly action: 'structure_changed';
  readonly lines: never[];
}

/** About the people themselves. Phone numbers as they were at that moment. */
export interface PersonEntry extends AuthoredFacts, Omit<AuditedPerson, 'lines'> {
  readonly action: 'user_added';
  readonly lines: never[];
}

export interface PersonChangeEntry extends AuthoredFacts, Omit<AuditedPersonChange, 'lines'> {
  readonly action: 'user_changed';
  readonly lines: never[];
}

export interface InvitationEntry extends AuthoredFacts, Omit<AuditedInvitation, 'lines'> {
  readonly action: 'invitation_given';
  readonly lines: never[];
}

export interface PasswordEntry extends AuthoredFacts, Omit<AuditedPassword, 'lines'> {
  readonly action: 'password_set';
  readonly lines: never[];
}

export type AuditEntry = PersonEntry | PersonChangeEntry | InvitationEntry | PasswordEntry | AdditionEntry | ChangeEntry | DocumentEntry | RecipeEntry | ShiftEntry | AgreedPriceEntry | OrderEntry | FoodCostTargetEntry | ShortageReviewEntry | PriceRiseReviewEntry;

function isDocumentAction(action: string): action is DocumentAction {
  return DOCUMENT_ACTIONS.some((known) => known === action);
}

function describeEntry({ id, at, action, documentId, content }: typeof auditLog.$inferSelect, userName: string | null): AuditEntry {
  const facts: EntryFacts = { id, at: at.toISOString() };
  if (action === 'shift_corrected' && 'shift' in content) return { ...content, ...facts, action, userName: null, lines: [] };
  if (userName !== null) {
    if (action === 'structure_added' && 'sent' in content) return { ...content, ...facts, action, userName, lines: [] };
    if (action === 'structure_changed' && 'structureId' in content) return { ...content, ...facts, action, userName, lines: [] };
    if (action === 'user_added' && 'addedUserId' in content) return { ...content, ...facts, action, userName, lines: [] };
    if (action === 'user_changed' && 'changedUserId' in content) return { ...content, ...facts, action, userName, lines: [] };
    if (action === 'invitation_given' && 'invitedUserId' in content) return { ...content, ...facts, action, userName, lines: [] };
    if (action === 'password_set' && 'passwordOfUserId' in content) return { ...content, ...facts, action, userName, lines: [] };
    if (action === 'food_cost_target_recorded' && 'foodCostTargetId' in content) return { ...content, ...facts, action, userName, lines: [] };
    if (action === 'recipe_recorded' && 'validFrom' in content && !('agreedPriceId' in content) && !('foodCostTargetId' in content)) return { ...content, ...facts, action, userName };
    if (action === 'agreed_price_recorded' && 'agreedPriceId' in content) return { ...content, ...facts, action, userName, lines: [] };
    if (action === 'shortage_reviewed' && 'shortageReviewId' in content) return { ...content, ...facts, action, userName };
    if (action === 'price_rise_reviewed' && 'priceRiseReviewId' in content) return { ...content, ...facts, action, userName };
    if (action === 'purchase_order_recorded' && 'purchaseOrderId' in content) return { ...content, ...facts, action, userName };
    if (isDocumentAction(action) && documentId !== null && 'happenedAt' in content) return { ...content, ...facts, action, documentId, userName };
  }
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
