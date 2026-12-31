import { type Decimal, decimal, foodCostTargetOn } from '@rms/domain';
import { and, asc, eq, gt, isNotNull, isNull, lte, or } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { brands, cities, foodCostTargets, pointsOfSale, venueBrands, venues, warehouses } from '../database/schema.ts';

export interface Venue {
  readonly id: string;
  readonly name: string;
  readonly city: string;
  readonly brandNames: string[];
  /** A till takes from one of its warehouses. */
  readonly hasTill: boolean;
}

/** Of a row of `venue_brands`: the brand works in the venue on the day. */
export function worksOn(day: string) {
  return and(lte(venueBrands.startsOn, day), or(isNull(venueBrands.endsOn), gt(venueBrands.endsOn, day)));
}

/** All of them by name, with the brands that work there on the day. */
export async function readVenues(transaction: NodePgDatabase, day: string): Promise<Venue[]> {
  const rows = await transaction.select({ id: venues.id, name: venues.name, city: cities.name }).from(venues).innerJoin(cities, eq(cities.id, venues.cityId)).orderBy(asc(venues.name), asc(venues.id));
  const working = await transaction
    .select({ venueId: venueBrands.venueId, name: brands.name })
    .from(venueBrands)
    .innerJoin(brands, eq(brands.id, venueBrands.brandId))
    .where(worksOn(day))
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

export interface Targets {
  /** Which one a venue has on a day. */
  readonly on: (venueId: string, day: string) => Decimal | undefined;
  /** Whether one of them begins before the day. Without it a target that begins on the day counts for all days before too. */
  readonly beginsBefore: (venueId: string, day: string) => boolean;
}

type TargetFacts = Pick<typeof foodCostTargets.$inferSelect, 'venueId' | 'percent' | 'validFrom' | 'recordingOrder'>;

export function targetsOf(rows: readonly TargetFacts[]): Targets {
  const byVenue = Map.groupBy(rows, ({ venueId }) => venueId);
  return {
    on(venueId, day) {
      const target = foodCostTargetOn(byVenue.get(venueId) ?? [], day);
      return target && decimal(target.percent);
    },
    beginsBefore: (venueId, day) => (byVenue.get(venueId) ?? []).some(({ validFrom }) => validFrom < day),
  };
}

export async function readTargets(transaction: NodePgDatabase, venueId?: string): Promise<Targets> {
  const rows = await transaction
    .select()
    .from(foodCostTargets)
    .where(venueId === undefined ? undefined : eq(foodCostTargets.venueId, venueId));
  return targetsOf(rows);
}
