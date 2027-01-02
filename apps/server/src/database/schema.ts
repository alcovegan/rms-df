import { DOCUMENT_KINDS, GIVEN_ROLES, type GivenRole } from '@rms/domain';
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
  uniqueIndex,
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

/** The same as `comparableName` of the domain, which the server asks first. The index holds whatever writes to the database. */
const comparable = (name: AnyPgColumn) => sql`replace(lower(btrim(regexp_replace(${name}, '\\s+', ' ', 'g'))), 'ё', 'е')`;

export const cities = rms.table(
  'cities',
  {
    id: id(),
    name: text().notNull(),
  },
  (table) => [uniqueIndex('cities_same_name').on(comparable(table.name))],
);

export const legalEntities = rms.table(
  'legal_entities',
  {
    id: id(),
    name: text().notNull(),
  },
  (table) => [uniqueIndex('legal_entities_same_name').on(comparable(table.name))],
);

export const brands = rms.table(
  'brands',
  {
    id: id(),
    name: text().notNull(),
    /** Empty for a brand on its own and for an umbrella brand itself. */
    umbrellaBrandId: uuid().references((): AnyPgColumn => brands.id),
  },
  (table) => [
    check('brands_not_own_umbrella', sql`${table.umbrellaBrandId} <> ${table.id}`),
    uniqueIndex('brands_same_name').on(comparable(table.name)),
  ],
);

/** Two venues and two warehouses may have one name in a database from before the server refused it, so there is no index. */
export const venues = rms.table('venues', {
  id: id(),
  name: text().notNull(),
  cityId: uuid()
    .notNull()
    .references(() => cities.id),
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

/**
 * How many percent of its revenue a venue may spend on products. Only added: the one in force on a day is found like a
 * recipe, and the first one of a venue counts for the days before it too: `foodCostTargetOn` of the calculation.
 */
export const foodCostTargets = rms.table(
  'food_cost_targets',
  {
    /** Made by the phone, so that a repeated sending is recognised. */
    id: uuid().primaryKey(),
    venueId: uuid()
      .notNull()
      .references(() => venues.id),
    percent: numeric().notNull(),
    /** A day in the time zone of the venue. The server writes it: the day before the recording. */
    validFrom: date().notNull(),
    authorId: uuid()
      .notNull()
      .references((): AnyPgColumn => users.id),
    recordedAt: moment().notNull().default(sql`clock_timestamp()`),
    recordingOrder: bigint({ mode: 'number' }).notNull().generatedAlwaysAsIdentity(),
  },
  (table) => [
    unique('food_cost_targets_recording_order').on(table.recordingOrder),
    index().on(table.venueId),
    check('food_cost_targets_percent', sql`${table.percent} > 0 and ${table.percent} <= 100 and ${table.percent} = round(${table.percent}, 1)`),
  ],
);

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
    /** As the till names it, known to RMS or not. Empty for a shift from before RMS has asked for it. */
    pointOfSaleId: uuid(),
    /**
     * Grows whenever something is written into this version: while the shift is going on, or when the till tells what it
     * had not told before. Together with the version it says whether the costs belong to what the shift is now.
     */
    revision: integer().notNull().default(1),
    /** Counted by the till: the lines do not tell receipts without a number apart. */
    receiptCount: integer().notNull(),
    /** The exact sum of the lines. */
    total: numeric().notNull(),
  },
  (table) => [
    unique('shift_versions_shift_id_version').on(table.shiftId, table.version),
    // The morning screen asks for the shifts of 28 days.
    index().on(table.accountingDay),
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
    /** When the receipt was paid, the same for all lines with its number. Empty if the till has not said it. */
    soldAt: moment(),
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
    /** The next visit asks about everything since then, once: RMS wants to know something new about earlier shifts. */
    asksAgainSince: moment(),
  },
  (table) => [check('till_exchange_is_only_row', sql`${table.isOnlyRow}`)],
);

/*
 * People and goods.
 */

/** A person who records something. How they get in stands in tables of its own. */
export const users = rms.table('users', {
  id: id(),
  name: text().notNull(),
  position: text().notNull(),
});

/** Whoever has no row here has no phone and is no owner. */
export const userAccess = rms.table('user_access', {
  userId: uuid()
    .primaryKey()
    .references(() => users.id),
  /** As `readPhone` of the domain writes it. */
  phone: text().unique('user_access_phone'),
  /** Only commands on the server make somebody an owner: the role of the server may not write here. */
  isOwner: boolean().notNull().default(false),
});

/**
 * What somebody may do, each role once. Where stands in the two tables below, unless it is the whole group. Whoever has no row here and is no
 * owner sees only themself. An owner needs none, and if there are some all the same, being an owner wins.
 */
export const userRoles = rms.table(
  'user_roles',
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    role: text({ enum: GIVEN_ROLES }).notNull(),
    /** Then it has no places. */
    wholeGroup: boolean().notNull(),
  },
  (table) => [
    // A second time the same role would only be more places: those are added to the one that is there.
    unique('user_roles_user_id_role').on(table.userId, table.role),
    check('user_roles_role', sql`${table.role} in ('brand_manager', 'chef', 'purchasing_manager', 'buyer', 'manager', 'assistant_manager', 'accountant')`),
  ],
);

/** The role works in every venue that stands in the city, also in one that opens later. */
export const userRoleCities = rms.table(
  'user_role_cities',
  {
    roleId: uuid()
      .notNull()
      .references(() => userRoles.id),
    cityId: uuid()
      .notNull()
      .references(() => cities.id),
  },
  (table) => [primaryKey({ columns: [table.roleId, table.cityId] })],
);

export const userRoleVenues = rms.table(
  'user_role_venues',
  {
    roleId: uuid()
      .notNull()
      .references(() => userRoles.id),
    venueId: uuid()
      .notNull()
      .references(() => venues.id),
  },
  (table) => [primaryKey({ columns: [table.roleId, table.venueId] })],
);

/** Only of people who have chosen one. */
export const userPasswords = rms.table('user_passwords', {
  userId: uuid()
    .primaryKey()
    .references(() => users.id),
  /** `users/password-hash.ts` says what stands in it. */
  passwordHash: text().notNull(),
  setAt: moment().notNull().default(sql`clock_timestamp()`),
});

/** Links with which a person chooses a password. Works once, until its end, and only as long as there is no newer one. */
export const userInvitations = rms.table(
  'user_invitations',
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    /** Who has read the database still cannot open the link. */
    tokenHash: text().notNull().unique('user_invitations_token_hash'),
    /** Empty if a command on the server has made it. */
    createdBy: uuid().references(() => users.id),
    createdAt: moment().notNull().default(sql`clock_timestamp()`),
    expiresAt: moment().notNull(),
    usedAt: moment(),
    cancelledAt: moment(),
  },
  (table) => [index().on(table.userId)],
);

/** Who is signed in on which browser. A row that is gone or too old lets nobody in any more. */
export const userSessions = rms.table(
  'user_sessions',
  {
    tokenHash: text().primaryKey(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    createdAt: moment().notNull().default(sql`clock_timestamp()`),
    expiresAt: moment().notNull(),
  },
  (table) => [index().on(table.userId)],
);

/** Attempts in a row that did not succeed, also for numbers that nobody has. `users/guessing.ts` has the rules. */
export const signInFailures = rms.table(
  'sign_in_failures',
  {
    phone: text().primaryKey(),
    failures: integer().notNull(),
    lastAt: moment().notNull(),
    /** Until then nobody gets in with this number. Empty as long as there were only a few. */
    waitUntil: moment(),
  },
  (table) => [index().on(table.lastAt)],
);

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
 * Dishes of the brand menu and what connects them with the till. There is no page for them yet, so the server only reads.
 */

export const dishes = rms.table('dishes', {
  id: id(),
  name: text().notNull(),
  brandId: uuid()
    .notNull()
    .references(() => brands.id),
});

/** In force like a recipe: the latest that has begun. */
export const dishPrices = rms.table(
  'dish_prices',
  {
    dishId: uuid()
      .notNull()
      .references(() => dishes.id),
    /** A day in the time zone of the venue. */
    validFrom: date().notNull(),
    price: numeric().notNull(),
  },
  (table) => [primaryKey({ columns: [table.dishId, table.validFrom] }), check('dish_prices_price', sql`${table.price} >= 0`)],
);

/** Where a till works. A venue may have several warehouses, so the link is written down and not guessed. */
export const pointsOfSale = rms.table('points_of_sale', {
  /** The one that the till names. */
  id: uuid().primaryKey(),
  name: text().notNull(),
  /** Its sales take from there. */
  warehouseId: uuid()
    .notNull()
    .references(() => warehouses.id),
});

/** Which dish of ours a dish of the till is. By the code alone: a dish that is renamed in the till stays matched. */
export const dishMatches = rms.table('dish_matches', {
  tillDishCode: text().primaryKey(),
  dishId: uuid()
    .notNull()
    .references(() => dishes.id),
});

/*
 * Recipes. They are only added: the one in force on a day is the latest that has begun, and of two that begin on the same
 * day the one recorded later. A cooking keeps its own ingredients, so a recipe never changes what is already cooked.
 */

export const recipes = rms.table(
  'recipes',
  {
    /** Made by the phone, so that a repeated sending is recognised. */
    id: uuid().primaryKey(),
    /** Of a preparation or of a dish, never of both. */
    preparationId: uuid().references(() => stockItems.id),
    dishId: uuid().references(() => dishes.id),
    /** A day in the time zone of the venue. */
    validFrom: date().notNull(),
    /** How much comes out of the ingredients. For a dish these are portions. */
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
    index().on(table.dishId),
    check('recipes_of_one', sql`num_nonnulls(${table.preparationId}, ${table.dishId}) = 1`),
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
 * Purchases. A price that is agreed with a supplier and an order are only added: a price is replaced by one that begins later
 * or was recorded later, and an order keeps the price at which it was made. Neither of them touches the stock.
 */

/** There is no page for them yet, so the server only reads. */
export const suppliers = rms.table('suppliers', {
  id: id(),
  name: text().notNull(),
});

/** Which one is in force on a day: `agreedPriceInForce` of the calculation. */
export const agreedPrices = rms.table(
  'agreed_prices',
  {
    /** Made by the phone, so that a repeated sending is recognised. */
    id: uuid().primaryKey(),
    supplierId: uuid()
      .notNull()
      .references(() => suppliers.id),
    stockItemId: uuid()
      .notNull()
      .references(() => stockItems.id),
    /** For a unit. */
    price: numeric().notNull(),
    /** A day in the time zone of the venue. */
    validFrom: date().notNull(),
    /** The last day, it still belongs to the term. Empty: without an end. */
    validTo: date(),
    authorId: uuid()
      .notNull()
      .references(() => users.id),
    recordedAt: moment().notNull().default(sql`clock_timestamp()`),
    recordingOrder: bigint({ mode: 'number' }).notNull().generatedAlwaysAsIdentity(),
  },
  (table) => [
    unique('agreed_prices_recording_order').on(table.recordingOrder),
    index().on(table.supplierId, table.stockItemId),
    check('agreed_prices_price', sql`${table.price} > 0`),
    check('agreed_prices_term', sql`${table.validTo} >= ${table.validFrom}`),
  ],
);

/** What somebody has asked a supplier to bring. What has come for it is told by the receipts that name it. */
export const purchaseOrders = rms.table(
  'purchase_orders',
  {
    /** Made by the phone, so that a repeated sending is recognised. */
    id: uuid().primaryKey(),
    supplierId: uuid()
      .notNull()
      .references(() => suppliers.id),
    warehouseId: uuid()
      .notNull()
      .references(() => warehouses.id),
    authorId: uuid()
      .notNull()
      .references(() => users.id),
    recordedAt: moment().notNull().default(sql`clock_timestamp()`),
    recordingOrder: bigint({ mode: 'number' }).notNull().generatedAlwaysAsIdentity(),
  },
  (table) => [unique('purchase_orders_recording_order').on(table.recordingOrder)],
);

export const purchaseOrderLines = rms.table(
  'purchase_order_lines',
  {
    purchaseOrderId: uuid()
      .notNull()
      .references(() => purchaseOrders.id),
    /** 1, 2, 3 and so on, as the author has written them. */
    lineNumber: integer().notNull(),
    stockItemId: uuid()
      .notNull()
      .references(() => stockItems.id),
    quantity: numeric().notNull(),
    /** The price that the author has seen and that was in force then. */
    agreedPriceId: uuid()
      .notNull()
      .references(() => agreedPrices.id),
    /** Its amount: the comparison needs nothing but the order itself. */
    agreedPrice: numeric().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.purchaseOrderId, table.lineNumber] }),
    unique('purchase_order_lines_once').on(table.purchaseOrderId, table.stockItemId),
    check('purchase_order_lines_positive', sql`${table.quantity} > 0 and ${table.agreedPrice} > 0`),
  ],
);

/*
 * Documents that people record: goods receipts, opening balances, cookings and stock counts. They are the source of truth (docs/adr/0005),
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
    check('documents_kind', sql`${table.kind} in ('goods_receipt', 'stocktake', 'cooking', 'stock_count')`),
  ],
);

/** Quantity and cost of an item, exact numbers as text. The rest is explained at `StockBalance` of the calculation. */
export interface StoredBalance {
  readonly stockItemId: string;
  readonly quantity: string;
  readonly cost: string;
  readonly lastQuantity?: string | null;
  readonly lastCost?: string | null;
  readonly priceOfNothing?: string | null;
}

/** The stock as an author was told about it. */
export interface AnsweredBalance extends StoredBalance {
  /** After a correction: what a unit was worth before it, rounded to kopecks. Null if there was nothing. */
  readonly averagePriceBefore?: string | null;
  /** After a count: what it had found then. */
  readonly found?: FoundDifference;
  /**
   * After a goods receipt: when the item was counted last since the goods came, ISO 8601 in UTC. Null if it was not. Answers
   * from before the receipts had a moment of their own do not have it.
   */
  readonly countedAfter?: string | null;
}

/** What the books said right before a count, and by how much the count is more. Exact numbers as text. */
export interface FoundDifference {
  readonly bookQuantity: string;
  /** Below zero something is missing. */
  readonly quantityDifference: string;
  readonly costDifference: string;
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
    /** Only of a goods receipt: the order that the goods have come for. Every version keeps it. */
    purchaseOrderId: uuid().references(() => purchaseOrders.id),
    /**
     * Only of a goods receipt: its author was asked about an order, and there is none. Receipts from before the orders have
     * neither this nor an order: nobody was asked then, so nothing is said about them.
     */
    isOffAgreement: boolean().notNull().default(false),
  },
  (table) => [
    unique('document_versions_document_id_version').on(table.documentId, table.version),
    index().on(table.warehouseId, table.happenedAt),
    // What has come for an order, and which orders have got something last.
    index('document_versions_of_order')
      .on(table.purchaseOrderId, table.recordedAt)
      .where(sql`${table.purchaseOrderId} is not null`),
    index('document_versions_last_of_orders')
      .on(table.recordedAt)
      .where(sql`${table.purchaseOrderId} is not null and ${table.version} = 1`),
    index('document_versions_last_off_agreement')
      .on(table.recordedAt)
      .where(sql`${table.isOffAgreement} and ${table.version} = 1`),
    check('document_versions_purchase', sql`not (${table.isOffAgreement} and ${table.purchaseOrderId} is not null)`),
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
     * For a unit. Empty for what a cooking has taken and for what somebody has counted: that follows from the documents
     * before it. The kind of the document stands in another table, so only the program sees to it: docs/architecture.md.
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
    /** Below zero if more was sold than there was. Then the cost is below zero too. */
    quantity: numeric().notNull(),
    cost: numeric().notNull(),
    /** The last average price, not divided: so much money for so much. Empty as long as it is that of the balance itself. */
    lastQuantity: numeric(),
    lastCost: numeric(),
    /** The price of a line about nothing. Only if there has never been anything. */
    priceOfNothing: numeric(),
  },
  (table) => [primaryKey({ columns: [table.warehouseId, table.stockItemId] })],
);

/**
 * What every line of a count has found. What was counted stands in the document, and what the books said then follows from
 * everything before it. So this is as much calculated as the balances: `pnpm stock:recalculate` makes all rows again. What
 * the author was told is in `answered_stock` of the version.
 */
export const stockCountDifferences = rms.table(
  'stock_count_differences',
  {
    documentId: uuid()
      .notNull()
      .references(() => documents.id),
    lineNumber: integer().notNull(),
    /** Below zero if more had been sold than there was. */
    bookQuantity: numeric().notNull(),
    /** Below zero something is missing. */
    quantityDifference: numeric().notNull(),
    costDifference: numeric().notNull(),
  },
  (table) => [primaryKey({ columns: [table.documentId, table.lineNumber] })],
);

/**
 * Somebody has looked at some shortages and has said that nothing more is to be done. Changes neither the stock nor its money,
 * so it is no document. Only added: what is open again gets another review, and the last one of a count is the one that holds.
 */
export const shortageReviews = rms.table(
  'shortage_reviews',
  {
    /** Made by the phone, so that a repeated sending is recognised. */
    id: uuid().primaryKey(),
    authorId: uuid()
      .notNull()
      .references(() => users.id),
    recordedAt: moment().notNull().default(sql`clock_timestamp()`),
    /** Which one is the last: two of them may have the same time. */
    recordingOrder: bigint({ mode: 'number' }).notNull().generatedAlwaysAsIdentity(),
  },
  (table) => [unique('shortage_reviews_recording_order').on(table.recordingOrder)],
);

/** Every count that a reviewed shortage was made of, and what it had found then. */
export const shortageReviewLines = rms.table(
  'shortage_review_lines',
  {
    reviewId: uuid()
      .notNull()
      .references(() => shortageReviews.id),
    documentId: uuid()
      .notNull()
      .references(() => documents.id),
    /** Of the count. Its difference is calculated and may be made anew at any time, so nothing refers to that row. */
    lineNumber: integer().notNull(),
    /** An item may be missing twice in a warehouse, at two times. Reviewed together, these are its shortages 1 and 2. */
    shortageNumber: integer().notNull().default(1),
    /** As long as it is still the same, the count is reviewed. */
    quantityDifference: numeric().notNull(),
  },
  (table) => [primaryKey({ columns: [table.reviewId, table.documentId, table.lineNumber] }), index().on(table.documentId, table.lineNumber)],
);

/**
 * Somebody has looked at some goods that have become dearer. Changes neither prices nor the stock, so it is no document. Only
 * added: from then on the next price is compared with the reviewed one.
 */
export const priceRiseReviews = rms.table('price_rise_reviews', {
  /** Made by the phone, so that a repeated sending is recognised. */
  id: uuid().primaryKey(),
  authorId: uuid()
    .notNull()
    .references(() => users.id),
  recordedAt: moment().notNull().default(sql`clock_timestamp()`),
});

export const priceRiseReviewLines = rms.table(
  'price_rise_review_lines',
  {
    reviewId: uuid()
      .notNull()
      .references(() => priceRiseReviews.id),
    warehouseId: uuid()
      .notNull()
      .references(() => warehouses.id),
    stockItemId: uuid()
      .notNull()
      .references(() => stockItems.id),
    /** The last one of the rise. */
    receiptId: uuid()
      .notNull()
      .references(() => documents.id),
    /** For a unit, one that does not end is cut: `receiptPriceOf` of the calculation. As long as the receipt has this price, it is reviewed. */
    price: numeric().notNull(),
  },
  (table) => [primaryKey({ columns: [table.reviewId, table.warehouseId, table.stockItemId] }), index().on(table.receiptId, table.stockItemId)],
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
    /** Which rows of `costed_sales` are older than the moment: their number and the sum of their `row_order`. */
    earlierSales: text().notNull().default('0 0'),
    /** Every item that any earlier document has touched. Not `jsonb`: the checksum needs the text as it was written. */
    balances: json().$type<readonly StoredBalance[]>().notNull(),
    checksum: text().notNull(),
  },
  (table) => [primaryKey({ columns: [table.warehouseId, table.before] })],
);

/*
 * What the shifts in force have taken from the stock and what that costs. Calculated from the shifts, the recipes, the
 * matches, the points of sale and the documents, never a source of anything: `pnpm stock:recalculate` makes all rows again.
 */

/** Why nothing is taken for a sale. If several are true, the first one counts. */
export const SALE_PROBLEMS = ['unmatched', 'no_recipe', 'no_warehouse'] as const;
export type SaleProblem = (typeof SALE_PROBLEMS)[number];

export interface TakenAmount {
  readonly stockItemId: string;
  readonly quantity: string;
}

/**
 * Everything of one dish that one shift has sold at one moment. A row is written in the turn of its warehouse, and what is
 * in it never changes, only its costs do. A sale that has changed gets a new row.
 */
export const costedSales = rms.table(
  'costed_sales',
  {
    /** Grows with every row, so a state of the warehouse notices another row in the place of an earlier one. */
    rowOrder: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    /** Of the point of sale. Empty if nobody knows it. */
    warehouseId: uuid().references(() => warehouses.id),
    shiftId: uuid()
      .notNull()
      .references(() => shifts.id),
    soldAt: moment().notNull(),
    /** Empty for all sales that the till has told without a code. */
    dishCode: text(),
    dishId: uuid().references(() => dishes.id),
    /** The one in force on the accounting day of the shift. */
    recipeId: uuid().references(() => recipes.id),
    problem: text({ enum: SALE_PROBLEMS }),
    /** Portions. */
    quantity: numeric().notNull(),
    /** What the guests have paid. */
    sum: numeric().notNull(),
    /** What the recipe takes for so many portions. */
    taken: json().$type<readonly TakenAmount[]>().notNull(),
    /** In the order of `taken`: the money, or null if no document had touched the item yet, and then nothing was taken. */
    costs: json().$type<readonly (string | null)[]>(),
    /** Empty if it is not known. */
    cost: numeric(),
  },
  (table) => [
    unique('costed_sales_once').on(table.shiftId, table.soldAt, table.dishCode).nullsNotDistinct(),
    // The order of the rows is there too, so a state is checked without reading the table.
    index().on(table.warehouseId, table.soldAt, table.rowOrder),
    index().on(table.dishId),
  ],
);

/** A shift without a row here, or with one of an earlier revision, is still to be calculated. */
export const shiftCosts = rms.table('shift_costs', {
  shiftId: uuid()
    .primaryKey()
    .references(() => shifts.id),
  /** What the costs belong to. */
  shiftVersionId: uuid()
    .notNull()
    .references(() => shiftVersions.id),
  revision: integer().notNull(),
  /** A recipe, a match or a point of sale is not the same any more. */
  isOutdated: boolean().notNull().default(false),
  /** The sum of the known costs. Empty if none is known. */
  cost: numeric(),
  /** Of the sales whose cost is not known. */
  revenueWithoutCost: numeric().notNull(),
});

export const DOCUMENT_ACTIONS = ['goods_receipt_recorded', 'stocktake_recorded', 'cooking_recorded', 'stock_count_recorded', 'price_corrected'] as const;
export type DocumentAction = (typeof DOCUMENT_ACTIONS)[number];
export const AUDIT_ACTIONS = [...DOCUMENT_ACTIONS, 'recipe_recorded', 'shift_corrected', 'agreed_price_recorded', 'purchase_order_recorded', 'food_cost_target_recorded', 'shortage_reviewed', 'price_rise_reviewed', 'structure_added', 'structure_changed', 'user_added', 'user_changed', 'invitation_given', 'password_set', 'role_changed'] as const;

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
  /**
   * Only of a goods receipt: from whom the goods were ordered, or null for an off-agreement purchase. Entries from before the
   * orders do not have it: nobody was asked then.
   */
  readonly purchase?: { readonly supplierName: string } | null;
  readonly lines: (AuditedItem & Partial<FoundDifference> & {
    readonly stockItemId: string;
    /** Nobody writes a price into a cooking or a count. */
    readonly price?: string;
    /** Only of a correction. */
    readonly previousPrice?: string;
  })[];
}

export interface AuditedRecipe {
  readonly recipeId: string;
  /** What comes out of it. A recipe of a dish has `dish` instead. */
  readonly preparation?: AuditedItem;
  readonly dish?: { readonly name: string; readonly portions: string };
  readonly validFrom: string;
  readonly lines: (AuditedItem & { readonly stockItemId: string })[];
}

/** The till has changed a shift that was closed. The versions of the shift have the rest. */
export interface AuditedShift {
  readonly shift: { readonly id: string; readonly number: number; readonly accountingDay: string | null };
  readonly total: string;
  readonly previousTotal: string;
  readonly receiptCount: number;
  readonly previousReceiptCount: number;
  readonly lines: readonly never[];
}

interface AuditedSupplier {
  readonly id: string;
  readonly name: string;
}

export interface AuditedAgreedPrice {
  readonly agreedPriceId: string;
  readonly supplier: AuditedSupplier;
  readonly item: Pick<AuditedItem, 'name' | 'unit'> & { readonly stockItemId: string };
  readonly price: string;
  readonly validFrom: string;
  readonly validTo: string | null;
  readonly lines: readonly never[];
}

export interface AuditedOrder {
  readonly purchaseOrderId: string;
  readonly supplier: AuditedSupplier;
  readonly warehouseName: string;
  /** With the agreed prices. */
  readonly lines: (AuditedItem & { readonly stockItemId: string; readonly price: string })[];
}

export interface AuditedFoodCostTarget {
  readonly foodCostTargetId: string;
  readonly venue: { readonly id: string; readonly name: string };
  readonly percent: string;
  /** What was in force until then. Null for the first one of the venue. */
  readonly previousPercent: string | null;
  readonly validFrom: string;
  readonly lines: readonly never[];
}

export interface AuditedShortageReview {
  readonly shortageReviewId: string;
  /** The shortages as they were at that moment. */
  readonly lines: (AuditedItem & {
    readonly stockItemId: string;
    readonly cost: string;
    readonly warehouseName: string;
    /** Whoever reads the entry may see only some of the warehouses. Entries from before the roles do not have it. */
    readonly warehouseId?: string;
    /** The last count of the shortage, ISO 8601 in UTC. */
    readonly countedAt: string;
  })[];
}

export interface AuditedPriceRiseReview {
  readonly priceRiseReviewId: string;
  /** The rises as they were at that moment. */
  readonly lines: (Pick<AuditedItem, 'name' | 'unit'> & {
    readonly stockItemId: string;
    readonly warehouseName: string;
    /** As in `AuditedShortageReview`. */
    readonly warehouseId?: string;
    readonly earlierPrice: string;
    readonly price: string;
    readonly extraCost: string;
  })[];
}

export const STRUCTURE_KINDS = ['city', 'brand', 'legal_entity', 'venue', 'warehouse'] as const;
export type StructureKind = (typeof STRUCTURE_KINDS)[number];

/** What a person has added to the structure of the group, the way it was sent. */
export type StructureAddition =
  | { readonly kind: 'city' | 'legal_entity'; readonly id: string; readonly name: string }
  | { readonly kind: 'brand'; readonly id: string; readonly name: string; readonly umbrellaBrandId: string | null }
  | {
      readonly kind: 'venue';
      readonly id: string;
      readonly name: string;
      readonly cityId: string;
      readonly address: string;
      readonly brandIds: readonly string[];
      readonly warehouse: { readonly id: string; readonly name: string; readonly legalEntityId: string };
    }
  | { readonly kind: 'warehouse'; readonly id: string; readonly name: string; readonly venueId: string | null; readonly legalEntityId: string };

export interface AuditedAddition {
  readonly kind: StructureKind;
  readonly name: string;
  readonly cityName?: string;
  readonly address?: string;
  readonly brandNames?: readonly string[];
  readonly warehouseName?: string;
  readonly umbrellaBrandName?: string | null;
  readonly venueName?: string | null;
  readonly legalEntityName?: string;
  /** Tells the same thing sent again from another one, also after somebody has corrected it. */
  readonly sent: StructureAddition;
  readonly lines: readonly never[];
}

export const CHANGED_FIELDS = ['name', 'address', 'city', 'umbrellaBrand'] as const;

export interface AuditedChange {
  readonly kind: StructureKind;
  readonly structureId: string;
  /** The one before. */
  readonly name: string;
  /** Only what is different, in names. Null: no umbrella brand. */
  readonly changes: readonly { readonly field: (typeof CHANGED_FIELDS)[number]; readonly from: string | null; readonly to: string | null }[];
  readonly lines: readonly never[];
}

/** Everything that an owner writes down about a person. */
export interface PersonValues {
  readonly name: string;
  readonly position: string;
  readonly phone: string;
}

/** A command on the server has done it and nobody in RMS, so the person themself stands there as the author. */
interface MaybeByCommand {
  readonly byCommand?: true;
}

/** A role and where it works, by ids, as an owner sends it. */
export interface RoleByIds {
  readonly role: GivenRole;
  readonly wholeGroup: boolean;
  /** Both empty for the whole group, otherwise at least one of them is not. */
  readonly cityIds: readonly string[];
  readonly venueIds: readonly string[];
}

export interface AuditedPerson extends MaybeByCommand {
  /** Under this id somebody was added. The same person sent again is recognised by it, also after a correction. */
  readonly addedUserId: string;
  readonly name: string;
  readonly position: string;
  readonly phone: string;
  /** The roles that came along with them. Only there to recognise the same person sent again, `role_changed` tells people about them. */
  readonly sentRoles?: readonly RoleByIds[];
  /** The same in entries from before there could be several. */
  readonly sentRole?: RoleByIds;
  readonly lines: readonly never[];
}

export const PERSON_FIELDS = ['name', 'position', 'phone'] as const;

export interface AuditedPersonChange extends MaybeByCommand {
  readonly changedUserId: string;
  /** The one before. */
  readonly name: string;
  /** Only what is different. Null: there was no phone. */
  readonly changes: readonly { readonly field: (typeof PERSON_FIELDS)[number]; readonly from: string | null; readonly to: string | null }[];
  readonly lines: readonly never[];
}

/** Never the link itself: whoever reads the journal could open it. */
export interface AuditedInvitation extends MaybeByCommand {
  readonly invitedUserId: string;
  /** Whom the link was given to. */
  readonly name: string;
  readonly lines: readonly never[];
}

export interface AuditedPassword {
  readonly passwordOfUserId: string;
  readonly lines: readonly never[];
}

/** With the names of the places as they were at that moment, in the order of the ids. */
export interface AuditedRole extends RoleByIds {
  readonly cityNames: readonly string[];
  readonly venueNames: readonly string[];
}

export interface AuditedRoleChange extends MaybeByCommand {
  /** Whose role it is. */
  readonly userId: string;
  readonly name: string;
  /** Null: none. */
  readonly earlier: AuditedRole | null;
  readonly now: AuditedRole | null;
  readonly lines: readonly never[];
}

/** Who did what and when. The database lets the server only add and read. */
export const auditLog = rms.table(
  'audit_log',
  {
    id: id(),
    /** The order of the entries: two of them may have the same time. */
    entryOrder: bigint({ mode: 'number' }).notNull().generatedAlwaysAsIdentity(),
    at: moment().notNull().default(sql`clock_timestamp()`),
    /** Empty if the till has done it. */
    userId: uuid().references(() => users.id),
    action: text({ enum: AUDIT_ACTIONS }).notNull(),
    /** Empty for everything that is no document of the stock: a recipe, a shift, an agreed price, an order, a food cost target, a review, a part of the structure and everything about the people. */
    documentId: uuid().references(() => documents.id),
    content: jsonb().$type<AuditedDocument | AuditedRecipe | AuditedShift | AuditedAgreedPrice | AuditedOrder | AuditedFoodCostTarget | AuditedShortageReview | AuditedPriceRiseReview | AuditedAddition | AuditedChange | AuditedPerson | AuditedPersonChange | AuditedInvitation | AuditedPassword | AuditedRoleChange>().notNull(),
  },
  (table) => [
    unique('audit_log_entry_order').on(table.entryOrder),
    check(
      'audit_log_document',
      sql`(${table.action} in ('recipe_recorded', 'shift_corrected', 'agreed_price_recorded', 'purchase_order_recorded', 'food_cost_target_recorded', 'shortage_reviewed', 'price_rise_reviewed', 'structure_added', 'structure_changed', 'user_added', 'user_changed', 'invitation_given', 'password_set', 'role_changed')) = (${table.documentId} is null)`,
    ),
    check('audit_log_user', sql`${table.userId} is not null or ${table.action} = 'shift_corrected'`),
  ],
);
