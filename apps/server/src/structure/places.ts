import { sql } from 'drizzle-orm';

import { cities, venues, warehouses } from '../database/schema.ts';

/** Where something is: names may repeat in other venues and cities, so all of them are told. */
export interface Place {
  readonly warehouseId: string;
  readonly warehouseName: string;
  /** Null for a warehouse of the whole group, and so are the names of venue and city. */
  readonly venueId: string | null;
  readonly venueName: string | null;
  /** Null also if the group has only one city: then it tells nothing. */
  readonly cityName: string | null;
}

/** Of a query that joins `cities`. */
export const CITY_NAME = sql<string | null>`case when (select count(*) from ${cities}) > 1 then ${cities.name} end`;

/** Of a query that joins `warehouses` and then, as far as there are any, `venues` and `cities`. */
export const PLACE = { warehouseId: warehouses.id, warehouseName: warehouses.name, venueId: venues.id, venueName: venues.name, cityName: CITY_NAME };
