import type { Scope } from '@rms/domain';
import { sql } from 'drizzle-orm';

import { venueInScope } from '../access/scope.ts';
import { cities, venues, warehouses } from '../database/schema.ts';

/** Where something is: names may repeat in other venues and cities, so all of them are told. */
export interface Place {
  readonly warehouseId: string;
  readonly warehouseName: string;
  /** Null for a warehouse of the whole group, and so are the names of venue and city. */
  readonly venueId: string | null;
  readonly venueName: string | null;
  /** Null also if all that the person sees is in one city: then it tells nothing. */
  readonly cityName: string | null;
}

/** Of a query that joins `cities`. */
const CITY_NAME = sql<string | null>`case when (select count(*) from ${cities}) > 1 then ${cities.name} end`;

/** For a smaller scope only the cities of its venues count: nobody is told that there are others. */
export function cityNameFor(scope: Scope) {
  const isOurs = venueInScope(venues.id, scope);
  return isOurs ? sql<string | null>`case when (select count(distinct ${venues.cityId}) from ${venues} where ${isOurs}) > 1 then ${cities.name} end` : CITY_NAME;
}

/** For the whole group. Of a query that joins `warehouses` and then, as far as there are any, `venues` and `cities`. */
export const PLACE = { warehouseId: warehouses.id, warehouseName: warehouses.name, venueId: venues.id, venueName: venues.name, cityName: CITY_NAME };

/** The same for whoever has this scope. */
export function placeFor(scope: Scope): typeof PLACE {
  return { ...PLACE, cityName: cityNameFor(scope) };
}
