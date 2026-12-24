import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  date,
  index,
  integer,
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
