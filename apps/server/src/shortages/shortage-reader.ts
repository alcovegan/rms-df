import { type Scope, sumOf } from '@rms/domain';
import { and, asc, desc, eq, inArray, max } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { venueInScope } from '../access/scope.ts';
import type { Database } from '../database/database.ts';
import { cities, documents, documentVersions, type stockItems, users, venues, warehouses } from '../database/schema.ts';
import { readItems } from '../stock/document-versions.ts';
import { type Place, placeFor } from '../structure/places.ts';
import { type OpenShortage, readOpenShortages } from './open-shortages.ts';

type StockItem = typeof stockItems.$inferSelect;

export interface ShownShortage extends Pick<OpenShortage, 'countId' | 'stockItemId' | 'countedAt' | 'since' | 'previousSurplus' | 'nextSurplus' | 'reviewedBefore'> {
  readonly name: string;
  readonly unit: StockItem['unit'];
  readonly kind: StockItem['kind'];
  readonly quantity: string;
  readonly cost: string;
  readonly userName: string;
  /** How many counts it is made of. */
  readonly countsTogether: number;
}

export interface WarehouseShortages extends Place {
  readonly cost: string;
  readonly items: ShownShortage[];
}

export interface LastCount {
  /** Null: of the warehouses of the whole group, only told to somebody with a role for all of it. */
  readonly venueId: string | null;
  readonly at: string;
}

export interface Shortages {
  readonly cost: string;
  /** Null if nobody has ever counted anything. */
  readonly lastCountAt: string | null;
  /** Of each venue in which somebody has ever counted, the newest first. */
  readonly lastCounts: LastCount[];
  readonly warehouses: WarehouseShortages[];
}

/** Everything that is missing now in the scope, read at one moment. */
export type ReadShortages = (scope: Scope) => Promise<Shortages>;

/** The largest money first. */
function compareCosts({ cost: one }: Pick<OpenShortage, 'cost'>, { cost: other }: Pick<OpenShortage, 'cost'>): number {
  if (one.isMoreThan(other)) return -1;
  return other.isMoreThan(one) ? 1 : 0;
}

function describe({ countId, stockItemId, quantity, cost, countedAt, since, previousSurplus, nextSurplus, reviewedBefore, counts }: OpenShortage, { name, unit, kind }: StockItem, userName: string): ShownShortage {
  return { countId, stockItemId, name, unit, kind, quantity: quantity.toString(), cost: cost.toString(), countedAt, userName, since, previousSurplus, nextSurplus, reviewedBefore, countsTogether: counts.length };
}

async function readLastCounts(transaction: NodePgDatabase, scope: Scope): Promise<LastCount[]> {
  const lastAt = max(documentVersions.happenedAt);
  const rows = await transaction
    .select({ venueId: warehouses.venueId, at: lastAt })
    .from(documentVersions)
    .innerJoin(documents, eq(documents.id, documentVersions.documentId))
    .innerJoin(warehouses, eq(warehouses.id, documentVersions.warehouseId))
    .where(and(eq(documents.kind, 'stock_count'), venueInScope(warehouses.venueId, scope)))
    .groupBy(warehouses.venueId)
    .orderBy(desc(lastAt), asc(warehouses.venueId));
  return rows.flatMap(({ venueId, at }) => (at === null ? [] : [{ venueId, at: at.toISOString() }]));
}

async function readAll(transaction: NodePgDatabase, scope: Scope): Promise<Shortages> {
  const lastCounts = await readLastCounts(transaction, scope);
  const lastCountAt = lastCounts[0]?.at ?? null;
  const open = await readOpenShortages(transaction, scope);
  if (open.length === 0) return { cost: '0', lastCountAt, lastCounts, warehouses: [] };

  // By name: of the same money the name decides.
  const items = await readItems(transaction, [...new Set(open.map(({ stockItemId }) => stockItemId))]);
  const placeOf = new Map(items.map(({ id }, place) => [id, place]));
  const authors = await transaction.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, [...new Set(open.map(({ authorId }) => authorId))]));
  const nameOfAuthor = new Map(authors.map(({ id, name }) => [id, name]));
  const byWarehouse = Map.groupBy(open, ({ warehouseId }) => warehouseId);
  const places = await transaction
    .select(placeFor(scope))
    .from(warehouses)
    .leftJoin(venues, eq(venues.id, warehouses.venueId))
    .leftJoin(cities, eq(cities.id, venues.cityId))
    .where(inArray(warehouses.id, [...byWarehouse.keys()]))
    .orderBy(asc(warehouses.name), asc(warehouses.id));

  const inWarehouses = places.map((where) => {
    const own = byWarehouse.get(where.warehouseId) ?? [];
    const inOrder = own
      .flatMap((shortage) => {
        const place = placeOf.get(shortage.stockItemId) ?? 0;
        const item = items[place];
        return item ? [{ shortage, item, place }] : [];
      })
      .toSorted(({ shortage: one, place }, { shortage: other, place: otherPlace }) => compareCosts(one, other) || place - otherPlace || Date.parse(other.countedAt) - Date.parse(one.countedAt));
    return {
      ...where,
      cost: sumOf(own.map(({ cost }) => cost)),
      items: inOrder.map(({ shortage, item }) => describe(shortage, item, nameOfAuthor.get(shortage.authorId) ?? '')),
    };
  });
  return {
    cost: sumOf(inWarehouses.map(({ cost }) => cost)).toString(),
    lastCountAt,
    lastCounts,
    warehouses: inWarehouses.toSorted(compareCosts).map((one) => ({ ...one, cost: one.cost.toString() })),
  };
}

export function createShortageReader({ inSnapshot }: Pick<Database, 'inSnapshot'>): ReadShortages {
  return (scope) => inSnapshot((transaction) => readAll(transaction, scope));
}
