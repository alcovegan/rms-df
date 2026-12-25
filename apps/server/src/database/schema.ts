import { DOCUMENT_KINDS } from '@rms/domain';
import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  json,
  jsonb,
  numeric,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * Tables of the product. The queue (`pgboss`) and the journal of migrations (`drizzle`) have schemas of their own, so
 * everything in this one belongs to us.
 */
export const rms = pgSchema('rms');

/*
 * The server works under the role `rms_app`, and a new table is closed to it. The migration that creates a table also
 * grants what the server needs there, see docs/conventions.md.
 */

const id = () => uuid().primaryKey().default(sql`uuidv7()`);
const moment = () => timestamp({ withTimezone: true });

/*
 * Structure of the group. A venue, a brand and a legal entity do not form a tree, the links between them act from a
 * date, and a warehouse belongs to one legal entity: docs/adr/0002.
 */

export const legalEntities = rms.table('legal_entities', {
  id: id(),
  name: text().notNull(),
});

export const brands = rms.table(
  'brands',
  {
    id: id(),
    name: text().notNull(),
    /** Empty for a brand on its own and for an umbrella brand itself. */
    umbrellaBrandId: uuid().references((): AnyPgColumn => brands.id),
  },
  (table) => [check('brands_not_own_umbrella', sql`${table.umbrellaBrandId} <> ${table.id}`)],
);

export const venues = rms.table('venues', {
  id: id(),
  name: text().notNull(),
  city: text().notNull(),
  /** Two venues may share one address. */
  address: text().notNull(),
});

/** Several brands may work in one venue at the same time, so the end of each of them is written down. */
export const venueBrands = rms.table(
  'venue_brands',
  {
    venueId: uuid()
      .notNull()
      .references(() => venues.id),
    brandId: uuid()
      .notNull()
      .references(() => brands.id),
    startsOn: date().notNull(),
    /** The first day without the brand, empty while it works. */
    endsOn: date(),
  },
  (table) => [
    primaryKey({ columns: [table.venueId, table.brandId, table.startsOn] }),
    check('venue_brands_ends_after_start', sql`${table.endsOn} > ${table.startsOn}`),
  ],
);

export const warehouses = rms.table('warehouses', {
  id: id(),
  name: text().notNull(),
  /** Empty for a warehouse of the whole group. */
  venueId: uuid().references(() => venues.id),
  /** The one owner of everything in it. Goods do not change their owner by a date: between owners they are sold. */
  legalEntityId: uuid()
    .notNull()
    .references(() => legalEntities.id),
});

/*
 * Exchange with the till. A shift is a document: when the till corrects a closed one, it gets a new version, and the earlier
 * ones stay as they were (docs/adr/0005). While a shift is going on for the first time, its only version grows. The last
 * version is the one in force.
 */

export const shifts = rms.table(
  'shifts',
  {
    id: id(),
    /** Given by the till, never changes. The number of a shift repeats. */
    tillShiftId: text().notNull(),
  },
  (table) => [unique('shifts_till_shift_id').on(table.tillShiftId)],
);

export const shiftVersions = rms.table(
  'shift_versions',
  {
    id: id(),
    shiftId: uuid()
      .notNull()
      .references(() => shifts.id),
    /** 1, 2, 3 and so on within the shift. */
    version: integer().notNull(),
    loadedAt: moment().notNull().defaultNow(),
    number: integer().notNull(),
    /** Set by the till, empty until the first sale. */
    accountingDay: date(),
    openedAt: moment().notNull(),
    /** Empty while the shift is going on. */
    closedAt: moment(),
    /** Counted by the till: the lines do not tell receipts without a number apart. */
    receiptCount: integer().notNull(),
    /** The exact sum of the lines. */
    total: numeric().notNull(),
  },
  (table) => [
    unique('shift_versions_shift_id_version').on(table.shiftId, table.version),
    check('shift_versions_receipt_count', sql`${table.receiptCount} >= 0`),
  ],
);

export const saleLines = rms.table(
  'sale_lines',
  {
    id: id(),
    shiftVersionId: uuid()
      .notNull()
      .references(() => shiftVersions.id),
    /** Empty for a receipt without a number. Several of them may stand in one line. */
    receiptNumber: integer(),
    /** Code and name of the dish in the till, not in the brand menu. */
    dishCode: text(),
    dishName: text(),
    quantity: numeric().notNull(),
    /** What the guests have paid, discounts included. */
    sum: numeric().notNull(),
  },
  (table) => [index().on(table.shiftVersionId)],
);

/** One row for the one till that RMS works with. */
export const tillExchange = rms.table(
  'till_exchange',
  {
    isOnlyRow: boolean().primaryKey().default(true),
    /** By it the till recognises RMS after a crash and does not count it twice. */
    visitorId: uuid().notNull().default(sql`uuidv4()`),
    lastSuccessAt: moment(),
  },
  (table) => [check('till_exchange_is_only_row', sql`${table.isOnlyRow}`)],
);

/*
 * People and goods.
 */

/** A person who records something. There is no login yet, so a person picks themself from this list. */
export const users = rms.table('users', {
  id: id(),
  name: text().notNull(),
  position: text().notNull(),
});

export const UNITS = ['kg', 'l', 'piece'] as const;
export type Unit = (typeof UNITS)[number];

/** Goods are bought, a preparation is made by the kitchen. Both have balances and can be ingredients. */
export const STOCK_ITEM_KINDS = ['goods', 'preparation'] as const;
export type StockItemKind = (typeof STOCK_ITEM_KINDS)[number];

export const stockItems = rms.table(
  'stock_items',
  {
    id: id(),
    name: text().notNull(),
    /** Quantities and prices of the item are always for this unit. */
    unit: text({ enum: UNITS }).notNull(),
    kind: text({ enum: STOCK_ITEM_KINDS }).notNull().default('goods'),
  },
  (table) => [
    check('stock_items_unit', sql`${table.unit} in ('kg', 'l', 'piece')`),
    check('stock_items_kind', sql`${table.kind} in ('goods', 'preparation')`),
  ],
);

/*
 * Recipes. They are only added: the one in force on a day is the latest that has begun, and of two that begin on the same
 * day the one recorded later. A cooking keeps its own ingredients, so a recipe never changes what is already cooked.
 */

export const recipes = rms.table(
  'recipes',
  {
    /** Made by the phone, so that a repeated sending is recognised. */
    id: uuid().primaryKey(),
    preparationId: uuid()
      .notNull()
      .references(() => stockItems.id),
    /** A day in the time zone of the venue. */
    validFrom: date().notNull(),
    /** How much comes out of the ingredients. */
    output: numeric().notNull(),
    authorId: uuid()
      .notNull()
      .references(() => users.id),
    recordedAt: moment().notNull().default(sql`clock_timestamp()`),
    recordingOrder: bigint({ mode: 'number' }).notNull().generatedAlwaysAsIdentity(),
  },
  (table) => [
    unique('recipes_recording_order').on(table.recordingOrder),
    index().on(table.preparationId),
    check('recipes_output', sql`${table.output} > 0`),
  ],
);

export const recipeIngredients = rms.table(
  'recipe_ingredients',
  {
    recipeId: uuid()
      .notNull()
      .references(() => recipes.id),
    /** 1, 2, 3 and so on, as the author has written them. */
    lineNumber: integer().notNull(),
    stockItemId: uuid()
      .notNull()
      .references(() => stockItems.id),
    /** How much is taken for the output of the recipe. */
    quantity: numeric().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.recipeId, table.lineNumber] }),
    unique('recipe_ingredients_once').on(table.recipeId, table.stockItemId),
    check('recipe_ingredients_quantity', sql`${table.quantity} > 0`),
  ],
);

/*
 * Documents that people record: goods receipts, stocktakes and cookings. They are the source of truth (docs/adr/0005),
 * and the database lets the server only add to them. A correction is a new version with all of its lines, the earlier ones
 * stay. The last version is the one in force. Shifts of the till are documents too, but they live in tables of their own
 * above.
 */

export const documents = rms.table(
  'documents',
  {
    /** Made by the phone, so that a repeated sending is recognised. */
    id: uuid().primaryKey(),
    kind: text({ enum: DOCUMENT_KINDS }).notNull(),
    /** Decides between documents that happened at the same moment. A correction does not move a document. */
    recordingOrder: bigint({ mode: 'number' }).notNull().generatedAlwaysAsIdentity(),
  },
  (table) => [
    unique('documents_recording_order').on(table.recordingOrder),
    check('documents_kind', sql`${table.kind} in ('goods_receipt', 'stocktake', 'cooking')`),
  ],
);

/** Quantity and cost of an item, exact numbers as text. */
export interface StoredBalance {
  readonly stockItemId: string;
  readonly quantity: string;
  readonly cost: string;
}

/** The stock as an author was told about it. */
export interface AnsweredBalance extends StoredBalance {
  /** After a correction: what a unit was worth before it, rounded to kopecks. Null if there was nothing. */
  readonly averagePriceBefore?: string | null;
}

export const documentVersions = rms.table(
  'document_versions',
  {
    /** Of a correction it is made by the phone, like the id of a document. */
    id: id(),
    documentId: uuid()
      .notNull()
      .references(() => documents.id),
    /** 1, 2, 3 and so on within the document. */
    version: integer().notNull(),
    warehouseId: uuid()
      .notNull()
      .references(() => warehouses.id),
    happenedAt: moment().notNull(),
    recordedAt: moment().notNull().default(sql`clock_timestamp()`),
    authorId: uuid()
      .notNull()
      .references(() => users.id),
    /**
     * What the author was told about the stock. Whoever sends the same document again gets the same answer, also if the
     * stock has changed since. Nothing is calculated from it.
     */
    answeredStock: jsonb().$type<readonly AnsweredBalance[]>().notNull(),
  },
  (table) => [
    unique('document_versions_document_id_version').on(table.documentId, table.version),
    index().on(table.warehouseId, table.happenedAt),
  ],
);

export const documentLines = rms.table(
  'document_lines',
  {
    documentVersionId: uuid()
      .notNull()
      .references(() => documentVersions.id),
    /** 1, 2, 3 and so on, as the author has written them. */
    lineNumber: integer().notNull(),
    stockItemId: uuid()
      .notNull()
      .references(() => stockItems.id),
    quantity: numeric().notNull(),
    /**
     * For a unit. Empty for what a cooking has taken: that follows from the documents before it. The kind of the document
     * stands in another table, so only the program sees to it: docs/architecture.md.
     */
    price: numeric(),
  },
  (table) => [
    primaryKey({ columns: [table.documentVersionId, table.lineNumber] }),
    index().on(table.stockItemId),
    check('document_lines_not_negative', sql`${table.quantity} >= 0 and ${table.price} >= 0`),
  ],
);

/** What a cooking has made. The ingredients that it has taken are the lines of its version. */
export const cookings = rms.table(
  'cookings',
  {
    documentVersionId: uuid()
      .primaryKey()
      .references(() => documentVersions.id),
    preparationId: uuid()
      .notNull()
      .references(() => stockItems.id),
    /** What has really come out. */
    quantity: numeric().notNull(),
    /** By which recipe. The lines count, so nothing changes if another recipe is recorded for that day. */
    recipeId: uuid()
      .notNull()
      .references(() => recipes.id),
    /** What the author was told about the money of the cooking, like `answered_stock`. Nothing is calculated from it. */
    answeredCost: numeric().notNull(),
  },
  (table) => [check('cookings_quantity', sql`${table.quantity} > 0`)],
);

/**
 * Calculated from the documents, never a source of anything: `pnpm stock:recalculate` makes all rows again. The average
 * price is cost divided by quantity and is not kept.
 */
export const stockBalances = rms.table(
  'stock_balances',
  {
    warehouseId: uuid()
      .notNull()
      .references(() => warehouses.id),
    stockItemId: uuid()
      .notNull()
      .references(() => stockItems.id),
    quantity: numeric().notNull(),
    cost: numeric().notNull(),
  },
  (table) => [primaryKey({ columns: [table.warehouseId, table.stockItemId] })],
);

/**
 * What was in a warehouse right before a moment, so that a new document is not calculated from the first one on. As much
 * calculated as the balances: `pnpm stock:recalculate` makes all rows again, and a missing one only costs time. The server
 * begins at a state only if the number and the checksum fit: `stock/warehouse-states.ts`.
 */
export const stockStates = rms.table(
  'stock_states',
  {
    warehouseId: uuid()
      .notNull()
      .references(() => warehouses.id),
    /** Everything that happened earlier is in the state, nothing of this moment is. */
    before: moment().notNull(),
    /** How many versions of documents of the warehouse are older than the moment. Another number: the state is outdated. */
    earlierVersions: integer().notNull(),
    /** Every item that any earlier document has touched. Not `jsonb`: the checksum needs the text as it was written. */
    balances: json().$type<readonly StoredBalance[]>().notNull(),
    checksum: text().notNull(),
  },
  (table) => [primaryKey({ columns: [table.warehouseId, table.before] })],
);

export const DOCUMENT_ACTIONS = ['goods_receipt_recorded', 'stocktake_recorded', 'cooking_recorded', 'price_corrected'] as const;
export type DocumentAction = (typeof DOCUMENT_ACTIONS)[number];
export const AUDIT_ACTIONS = [...DOCUMENT_ACTIONS, 'recipe_recorded'] as const;

interface AuditedItem {
  readonly name: string;
  readonly unit: Unit;
  readonly quantity: string;
}

/** Names are kept as they were at that moment: a later change of a name must not rewrite the past. */
export interface AuditedDocument {
  readonly warehouseName: string;
  /** ISO 8601 in UTC. */
  readonly happenedAt: string;
  /** Only of a cooking: what it has made. */
  readonly preparation?: AuditedItem;
  readonly lines: (AuditedItem & {
    readonly stockItemId: string;
    /** Nobody writes a price into a cooking. */
    readonly price?: string;
    /** Only of a correction. */
    readonly previousPrice?: string;
  })[];
}

export interface AuditedRecipe {
  readonly recipeId: string;
  /** What comes out of it. */
  readonly preparation: AuditedItem;
  readonly validFrom: string;
  readonly lines: (AuditedItem & { readonly stockItemId: string })[];
}

/** Who did what and when. The database lets the server only add and read. */
export const auditLog = rms.table(
  'audit_log',
  {
    id: id(),
    /** The order of the entries: two of them may have the same time. */
    entryOrder: bigint({ mode: 'number' }).notNull().generatedAlwaysAsIdentity(),
    at: moment().notNull().default(sql`clock_timestamp()`),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    action: text({ enum: AUDIT_ACTIONS }).notNull(),
    /** Empty for a recipe: it is not a document. */
    documentId: uuid().references(() => documents.id),
    content: jsonb().$type<AuditedDocument | AuditedRecipe>().notNull(),
  },
  (table) => [
    unique('audit_log_entry_order').on(table.entryOrder),
    check('audit_log_document', sql`(${table.action} = 'recipe_recorded') = (${table.documentId} is null)`),
  ],
);
