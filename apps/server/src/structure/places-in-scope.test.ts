import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { expect, test } from 'vitest';

import { cities, venues } from '../database/schema.ts';
import { cityNameFor } from './places.ts';

/** Never asked: only the text of the question is read. */
const database = drizzle('postgres://nobody@127.0.0.1:1/nothing', { casing: 'snake_case' });

test('whether a city is named is decided by the cities of the own venues: nobody learns that there are others', () => {
  const { sql } = database.select({ cityName: cityNameFor(new Set(['river'])) }).from(venues).innerJoin(cities, eq(cities.id, venues.cityId)).toSQL();
  expect(sql).toContain('(select count(distinct "rms"."venues"."city_id") from "rms"."venues" where "rms"."venues"."id" = any($1::uuid[])) > 1');
});
