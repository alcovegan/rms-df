import { asc, eq } from 'drizzle-orm';

import type { VenueDay } from '../calendar-day.ts';
import type { Database } from '../database/database.ts';
import { brands, cities, legalEntities, venueBrands, venues, warehouses } from '../database/schema.ts';
import { worksOn } from '../morning/venues.ts';
import { readToday } from '../purchases/read-today.ts';
import type { ShownStructure } from './structure-schemas.ts';

/** Every list by name, the brands of a venue too, all of them at one moment. */
export type ReadStructure = () => Promise<ShownStructure>;

export interface StructureReaderOptions extends Pick<Database, 'inSnapshot'> {
  readonly dayOf: VenueDay;
}

export function createStructureReader({ inSnapshot, dayOf }: StructureReaderOptions): ReadStructure {
  return () =>
    inSnapshot(async (database) => {
      const today = await readToday(database, dayOf);
      const working = await database
        .select({ venueId: venueBrands.venueId, brandId: brands.id })
        .from(venueBrands)
        .innerJoin(brands, eq(brands.id, venueBrands.brandId))
        .where(worksOn(today))
        .orderBy(asc(brands.name), asc(brands.id));
      const byVenue = Map.groupBy(working, ({ venueId }) => venueId);
      const allVenues = await database.select().from(venues).orderBy(asc(venues.name), asc(venues.id));
      return {
        cities: await database.select().from(cities).orderBy(asc(cities.name), asc(cities.id)),
        brands: await database.select().from(brands).orderBy(asc(brands.name), asc(brands.id)),
        legalEntities: await database.select().from(legalEntities).orderBy(asc(legalEntities.name), asc(legalEntities.id)),
        venues: allVenues.map((venue) => ({ ...venue, brandIds: (byVenue.get(venue.id) ?? []).map(({ brandId }) => brandId) })),
        warehouses: await database.select().from(warehouses).orderBy(asc(warehouses.name), asc(warehouses.id)),
      };
    });
}
