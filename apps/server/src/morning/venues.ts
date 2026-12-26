import { type Decimal, decimal, foodCostTargetOn } from '@rms/domain';
import { and, asc, eq, gt, isNotNull, isNull, lte, or } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { brands, foodCostTargets, pointsOfSale, venueBrands, venues, warehouses } from '../database/schema.ts';

export interface Venue {
  readonly id: string;
  readonly name: string;
  readonly city: string;
  readonly brandNames: string[];
  /** A till takes from one of its warehouses. */
  readonly hasTill: boolean;
}

/** All of them by name, with the brands that work there on the day. */
export async function readVenues(transaction: NodePgDatabase, day: string): Promise<Venue[]> {
  const rows = await transaction.select({ id: venues.id, name: venues.name, city: venues.city }).from(venues).orderBy(asc(venues.name), asc(venues.id));
  const working = await transaction
    .select({ venueId: venueBrands.venueId, name: brands.name })
    .from(venueBrands)
    .innerJoin(brands, eq(brands.id, venueBrands.brandId))
    .where(and(lte(venueBrands.startsOn, day), or(isNull(venueBrands.endsOn), gt(venueBrands.endsOn, day))))
    .orderBy(asc(brands.name), asc(brands.id));
  const tills = await transaction
    .selectDistinct({ venueId: warehouses.venueId })
    .from(pointsOfSale)
    .innerJoin(warehouses, eq(warehouses.id, pointsOfSale.warehouseId))
    .where(isNotNull(warehouses.venueId));
  const brandsOf = Map.groupBy(working, ({ venueId }) => venueId);
  const withTill = new Set(tills.map(({ venueId }) => venueId));
  return rows.map((venue) => ({ ...venue, brandNames: (brandsOf.get(venue.id) ?? []).map(({ name }) => name), hasTill: withTill.has(venue.id) }));
}

/** Tells which target a venue has on a day. */
export type TargetOn = (venueId: string, day: string) => Decimal | undefined;

export async function readTargets(transaction: NodePgDatabase, venueId?: string): Promise<TargetOn> {
  const rows = await transaction
    .select()
    .from(foodCostTargets)
    .where(venueId === undefined ? undefined : eq(foodCostTargets.venueId, venueId));
  const byVenue = Map.groupBy(rows, (row) => row.venueId);
  return (id, day) => {
    const target = foodCostTargetOn(byVenue.get(id) ?? [], day);
    return target && decimal(target.percent);
  };
}
