import { decimal, isNowhere, overlapOf, type Scope } from '@rms/domain';
import { and, asc, eq, inArray, lt } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { venueInScope } from '../access/scope.ts';
import type { Database } from '../database/database.ts';
import { cities, purchaseOrders, stockBalances, stockItems, suppliers, venues, warehouses } from '../database/schema.ts';
import { readItems } from '../stock/document-versions.ts';
import { type Place, placeFor } from '../structure/places.ts';
import type { View } from '../users/identify-user.ts';
import { type OpenRise, readOpenRises } from './open-rises.ts';
import { readFirstShown, type VenueClock } from './shown-days.ts';
import { readUnknownDishes, type UnknownDishes } from './unknown-dishes.ts';

type StockItem = typeof stockItems.$inferSelect;

export interface ShownRise extends Place, Pick<StockItem, 'name' | 'unit'>, Pick<OpenRise, 'stockItemId' | 'since' | 'receipts' | 'lastReceiptId'> {
  readonly earlierPrice: string;
  readonly price: string;
  readonly percent: string;
  readonly extraCost: string;
  /** Of the last receipt. Null if it came for no order. */
  readonly supplierName: string | null;
}

export interface ShownBelowZero extends Place, Pick<StockItem, 'name' | 'unit' | 'kind'> {
  readonly stockItemId: string;
  readonly quantity: string;
  /** Always null: only the whole history of the item would tell it. */
  readonly since: null;
}

export interface ToDealWith {
  /** Left out if the person sees costs and goods receipts together nowhere. */
  readonly priceRises?: ShownRise[];
  /** The same with the stock. */
  readonly belowZero?: ShownBelowZero[];
  readonly unknownDishes: UnknownDishes[];
}

/** Everything in the scope that is worth a look, read at one moment. */
export type ReadToDealWith = (view: Pick<View, 'scope' | 'seenIn'>) => Promise<ToDealWith>;

export interface ToDealWithReaderOptions extends Pick<Database, 'inSnapshot'>, VenueClock {}

/** The largest money first. What is worth the same stays in its order. */
function byMoney<T>(all: readonly T[], moneyOf: (one: T) => string): T[] {
  return all
    .map((one) => ({ one, money: decimal(moneyOf(one)) }))
    .toSorted((one, other) => Number(other.money.isMoreThan(one.money)) - Number(one.money.isMoreThan(other.money)))
    .map(({ one }) => one);
}

async function readSuppliers(transaction: NodePgDatabase, orderIds: readonly string[]): Promise<ReadonlyMap<string, string>> {
  if (orderIds.length === 0) return new Map();
  const rows = await transaction
    .select({ orderId: purchaseOrders.id, name: suppliers.name })
    .from(purchaseOrders)
    .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
    .where(inArray(purchaseOrders.id, [...orderIds]));
  return new Map(rows.map(({ orderId, name }) => [orderId, name]));
}

async function readRises(transaction: NodePgDatabase, since: Date, scope: Scope): Promise<ShownRise[]> {
  const rises = Map.groupBy(await readOpenRises(transaction, since, scope), ({ stockItemId }) => stockItemId);
  if (rises.size === 0) return [];
  const open = [...rises.values()].flat();
  const supplierOf = await readSuppliers(transaction, [...new Set(open.flatMap(({ lastOrderId }) => lastOrderId ?? []))]);
  const places = await transaction
    .select(placeFor(scope))
    .from(warehouses)
    .leftJoin(venues, eq(venues.id, warehouses.venueId))
    .leftJoin(cities, eq(cities.id, venues.cityId))
    .where(inArray(warehouses.id, [...new Set(open.map(({ warehouseId }) => warehouseId))]));
  const placeOf = new Map(places.map((place) => [place.warehouseId, place]));
  // By name: of the same money the name decides.
  const items = await readItems(transaction, [...rises.keys()]);
  const shown = items.flatMap(({ id, name, unit }) =>
    (rises.get(id) ?? []).flatMap(({ warehouseId, stockItemId, earlierPrice, price, percent, extraCost, since, receipts, lastReceiptId, lastOrderId }): ShownRise[] => {
      const place = placeOf.get(warehouseId);
      if (!place) return [];
      const supplierName = (lastOrderId !== null && supplierOf.get(lastOrderId)) || null;
      return [{ ...place, stockItemId, name, unit, earlierPrice: earlierPrice.toString(), price: price.toString(), percent: percent.toString(), extraCost: extraCost.toString(), since, receipts, lastReceiptId, supplierName }];
    }),
  );
  return byMoney(shown, ({ extraCost }) => extraCost);
}

/** More was sold than there was by the books, by name. */
async function readBelowZero(transaction: NodePgDatabase, scope: Scope): Promise<ShownBelowZero[]> {
  const rows = await transaction
    .select({
      ...placeFor(scope),
      stockItemId: stockItems.id,
      name: stockItems.name,
      unit: stockItems.unit,
      kind: stockItems.kind,
      quantity: stockBalances.quantity,
    })
    .from(stockBalances)
    .innerJoin(stockItems, eq(stockItems.id, stockBalances.stockItemId))
    .innerJoin(warehouses, eq(warehouses.id, stockBalances.warehouseId))
    .leftJoin(venues, eq(venues.id, warehouses.venueId))
    .leftJoin(cities, eq(cities.id, venues.cityId))
    .where(and(lt(stockBalances.quantity, '0'), venueInScope(warehouses.venueId, scope)))
    .orderBy(asc(stockItems.name), asc(stockItems.id), asc(warehouses.name), asc(warehouses.id));
  return rows.map((row) => ({ ...row, quantity: decimal(row.quantity).toString(), since: null }));
}

export function createToDealWithReader({ inSnapshot, ...clock }: ToDealWithReaderOptions): ReadToDealWith {
  return ({ scope, seenIn }) =>
    inSnapshot(async (transaction) => {
      const first = await readFirstShown(transaction, clock);
      const [withReceipts, withStock] = [overlapOf(scope, seenIn('goods_receipts')), overlapOf(scope, seenIn('stock'))];
      return {
        ...(!isNowhere(withReceipts) && { priceRises: await readRises(transaction, first.moment, withReceipts) }),
        ...(!isNowhere(withStock) && { belowZero: await readBelowZero(transaction, withStock) }),
        unknownDishes: byMoney(await readUnknownDishes(transaction, first.day, scope), ({ sum }) => sum),
      };
    });
}
