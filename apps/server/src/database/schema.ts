import { sql } from 'drizzle-orm';
import { type AnyPgColumn, check, date, pgSchema, primaryKey, text, uuid } from 'drizzle-orm/pg-core';

/**
 * Tables of the product. The queue (`pgboss`) and the journal of migrations (`drizzle`) have schemas of their own, so
 * everything in this one belongs to us.
 */
export const rms = pgSchema('rms');

const id = () => uuid().primaryKey().default(sql`uuidv7()`);

/*
 * Structure of the group. A venue, a brand and a legal entity do not form a tree, the links between them act from a
 * date: docs/adr/0002.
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
});

/** A warehouse has exactly one owner: the one with the latest date. So a link needs no end. */
export const warehouseLegalEntities = rms.table(
  'warehouse_legal_entities',
  {
    warehouseId: uuid()
      .notNull()
      .references(() => warehouses.id),
    legalEntityId: uuid()
      .notNull()
      .references(() => legalEntities.id),
    startsOn: date().notNull(),
  },
  (table) => [primaryKey({ columns: [table.warehouseId, table.startsOn] })],
);
