import type { Scope } from '@rms/domain';
import { and, asc, desc, eq, lt } from 'drizzle-orm';

import { venueInScope } from '../access/scope.ts';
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
  type AuditedRoleChange,
  type AuditedShift,
  type AuditedShortageReview,
  auditLog,
  DOCUMENT_ACTIONS,
  type DocumentAction,
  documentVersions,
  stockBalances,
  stockItems,
  users,
  venues,
  warehouses,
} from '../database/schema.ts';
import type { View } from '../users/identify-user.ts';
import { describeBalance, type NamedItem, type StockRow } from './balances.ts';
import { FIRST_VERSION } from './document-versions.ts';
import { entriesSeenBy, showOwnOnly } from './journal-scope.ts';

/** What the API shows at once. */
export const SHOWN_ENTRIES = 100;

export interface Warehouse {
  readonly id: string;
  readonly name: string;
  /** Both are null for a warehouse of the whole group. */
  readonly venueId: string | null;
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
  /** Of its warehouse, null for one of the whole group. The reader always tells it. */
  readonly venueId?: string | null;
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

export interface RoleEntry extends AuthoredFacts, Omit<AuditedRoleChange, 'lines'> {
  readonly action: 'role_changed';
  readonly lines: never[];
}

export type AuditEntry = RoleEntry | PersonEntry | PersonChangeEntry | InvitationEntry | PasswordEntry | AdditionEntry | ChangeEntry | DocumentEntry | RecipeEntry | ShiftEntry | AgreedPriceEntry | OrderEntry | FoodCostTargetEntry | ShortageReviewEntry | PriceRiseReviewEntry;

function isDocumentAction(action: string): action is DocumentAction {
  return DOCUMENT_ACTIONS.some((known) => known === action);
}

function describeEntry({ id, at, action, documentId, content }: typeof auditLog.$inferSelect, { userName, venueId }: { readonly userName: string | null; readonly venueId: string | null }): AuditEntry {
  const facts: EntryFacts = { id, at: at.toISOString() };
  if (action === 'shift_corrected' && 'shift' in content) return { ...content, ...facts, action, userName: null, lines: [] };
  if (userName !== null) {
    if (action === 'structure_added' && 'sent' in content) return { ...content, ...facts, action, userName, lines: [] };
    if (action === 'structure_changed' && 'structureId' in content) return { ...content, ...facts, action, userName, lines: [] };
    if (action === 'user_added' && 'addedUserId' in content) return { ...content, ...facts, action, userName, lines: [] };
    if (action === 'user_changed' && 'changedUserId' in content) return { ...content, ...facts, action, userName, lines: [] };
    if (action === 'invitation_given' && 'invitedUserId' in content) return { ...content, ...facts, action, userName, lines: [] };
    if (action === 'role_changed' && 'earlier' in content) return { ...content, ...facts, action, userName, lines: [] };
    if (action === 'password_set' && 'passwordOfUserId' in content) return { ...content, ...facts, action, userName, lines: [] };
    if (action === 'food_cost_target_recorded' && 'foodCostTargetId' in content) return { ...content, ...facts, action, userName, lines: [] };
    if (action === 'recipe_recorded' && 'validFrom' in content && !('agreedPriceId' in content) && !('foodCostTargetId' in content)) return { ...content, ...facts, action, userName };
    if (action === 'agreed_price_recorded' && 'agreedPriceId' in content) return { ...content, ...facts, action, userName, lines: [] };
    if (action === 'shortage_reviewed' && 'shortageReviewId' in content) return { ...content, ...facts, action, userName };
    if (action === 'price_rise_reviewed' && 'priceRiseReviewId' in content) return { ...content, ...facts, action, userName };
    if (action === 'purchase_order_recorded' && 'purchaseOrderId' in content) return { ...content, ...facts, action, userName };
    if (isDocumentAction(action) && documentId !== null && 'happenedAt' in content) return { ...content, ...facts, action, documentId, venueId, userName };
  }
  throw new Error(`The entry ${id} of the audit log does not fit its action`);
}

/** Everything about the stock that is only read. */
export interface StockReader {
  readonly readWarehouses: (scope: Scope) => Promise<Warehouse[]>;
  readonly readStockItems: () => Promise<NamedItem[]>;
  /** Undefined if there is no such warehouse in the scope. */
  readonly readStock: (warehouseId: string, scope: Scope) => Promise<StockRow[] | undefined>;
  /**
   * The newest first, of all entries that the person sees or of those before the given one. One more than is shown, if there is
   * one: so it is known whether there are older ones. Undefined if they do not see the given entry or if there is none.
   */
  readonly readAuditLog: (before: string | undefined, view: View) => Promise<AuditEntry[] | undefined>;
}

export function createStockReader({ api }: Pick<Database, 'api'>): StockReader {
  return {
    readWarehouses: (scope) =>
      api
        .select({ id: warehouses.id, name: warehouses.name, venueId: warehouses.venueId, venueName: venues.name })
        .from(warehouses)
        .leftJoin(venues, eq(venues.id, warehouses.venueId))
        .where(venueInScope(warehouses.venueId, scope))
        .orderBy(asc(warehouses.name), asc(warehouses.id)),

    readStockItems: () => api.select().from(stockItems).orderBy(asc(stockItems.name), asc(stockItems.id)),

    async readStock(warehouseId, scope) {
      const [[warehouse], rows] = await Promise.all([
        api.select({ id: warehouses.id }).from(warehouses).where(and(eq(warehouses.id, warehouseId), venueInScope(warehouses.venueId, scope))),
        api
          .select({ item: stockItems, balance: stockBalances })
          .from(stockBalances)
          .innerJoin(stockItems, eq(stockItems.id, stockBalances.stockItemId))
          .where(eq(stockBalances.warehouseId, warehouseId))
          .orderBy(asc(stockItems.name), asc(stockItems.id)),
      ]);
      return warehouse && rows.map(({ item, balance }) => describeBalance(item, balance));
    },

    async readAuditLog(before, view) {
      const isSeen = entriesSeenBy(view);
      const [cursor] = before === undefined ? [] : await api.select({ entryOrder: auditLog.entryOrder }).from(auditLog).where(and(eq(auditLog.id, before), isSeen));
      if (before !== undefined && !cursor) return undefined;
      const rows = await api
        .select({ entry: auditLog, userName: users.name, venueId: warehouses.venueId })
        .from(auditLog)
        .leftJoin(users, eq(users.id, auditLog.userId))
        .leftJoin(documentVersions, and(eq(documentVersions.documentId, auditLog.documentId), eq(documentVersions.version, FIRST_VERSION)))
        .leftJoin(warehouses, eq(warehouses.id, documentVersions.warehouseId))
        .where(and(cursor && lt(auditLog.entryOrder, cursor.entryOrder), isSeen))
        .orderBy(desc(auditLog.entryOrder))
        .limit(SHOWN_ENTRIES + 1);
      const facts = new Map(rows.map(({ entry, ...others }) => [entry.id, others]));
      const entries = await showOwnOnly(api, rows.map(({ entry }) => entry), view);
      return entries.map((entry) => describeEntry(entry, facts.get(entry.id) ?? { userName: null, venueId: null }));
    },
  };
}
