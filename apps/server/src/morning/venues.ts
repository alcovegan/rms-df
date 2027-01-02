import { type Decimal, decimal, foodCostTargetOn, type Scope } from '@rms/domain';
import { and, asc, eq, gt, isNotNull, isNull, lte, or } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { venueInScope } from '../access/scope.ts';
import { brands, cities, foodCostTargets, pointsOfSale, venueBrands, venues, warehouses } from '../database/schema.ts';

export interface Brand {
  readonly id: string;
  readonly name: string;
}

export interface Venue {
  readonly id: string;
  readonly name: string;
  readonly cityId: string;
  readonly city: string;
  readonly brandNames: string[];
  /** A till takes from one of its warehouses. */
  readonly hasTill: boolean;
}

/** Of a row of `venue_brands`: the brand works in the venue on the day. */
export function worksOn(day: string) {
  return and(lte(venueBrands.startsOn, day), or(isNull(venueBrands.endsOn), gt(venueBrands.endsOn, day)));
}

interface BrandOfVenue extends Brand, Pick<typeof venueBrands.$inferSelect, 'startsOn' | 'endsOn'> {}

/** The brands that work in a venue on the day. Of a venue that had none then, for example because it was added today: those of today. */
export function brandsOfVenue(links: readonly BrandOfVenue[], day: string, today: string): Brand[] {
  const on = (one: string) => links.filter(({ startsOn, endsOn }) => startsOn <= one && (endsOn === null || endsOn > one)).map(({ id, name }) => ({ id, name }));
  const then = on(day);
  return then.length > 0 ? then : on(today);
}

export interface VenueWithBrands extends Venue {
  /** By name. */
  readonly brands: readonly Brand[];
}

/** All of the scope by name, with the brands of the day, see `brandsOfVenue`. */
export async function readVenues(transaction: NodePgDatabase, day: string, today: string, scope: Scope): Promise<VenueWithBrands[]> {
  const rows = await transaction.select({ id: venues.id, name: venues.name, cityId: venues.cityId, city: cities.name }).from(venues).innerJoin(cities, eq(cities.id, venues.cityId)).where(venueInScope(venues.id, scope)).orderBy(asc(venues.name), asc(venues.id));
  const links = await transaction
    .select({ venueId: venueBrands.venueId, id: brands.id, name: brands.name, startsOn: venueBrands.startsOn, endsOn: venueBrands.endsOn })
    .from(venueBrands)
    .innerJoin(brands, eq(brands.id, venueBrands.brandId))
    .where(and(or(worksOn(day), worksOn(today)), venueInScope(venueBrands.venueId, scope)))
    .orderBy(asc(brands.name), asc(brands.id));
  const tills = await transaction
    .selectDistinct({ venueId: warehouses.venueId })
    .from(pointsOfSale)
    .innerJoin(warehouses, eq(warehouses.id, pointsOfSale.warehouseId))
    .where(and(isNotNull(warehouses.venueId), venueInScope(warehouses.venueId, scope)));
  const linksOf = Map.groupBy(links, ({ venueId }) => venueId);
  const withTill = new Set(tills.map(({ venueId }) => venueId));
  return rows.map((venue) => {
    const own = brandsOfVenue(linksOf.get(venue.id) ?? [], day, today);
    return { ...venue, brands: own, brandNames: own.map(({ name }) => name), hasTill: withTill.has(venue.id) };
  });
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

export async function readTargets(transaction: NodePgDatabase, scope: Scope): Promise<Targets> {
  const rows = await transaction
    .select()
    .from(foodCostTargets)
    .where(venueInScope(foodCostTargets.venueId, scope));
  return targetsOf(rows);
}
