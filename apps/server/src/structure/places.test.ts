import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { expect, test } from 'vitest';

import { cities, venues, warehouses } from '../database/schema.ts';
import { PLACE } from './places.ts';

/** Never asked: only the text of the question is read. */
const database = drizzle('postgres://nobody@127.0.0.1:1/nothing', { casing: 'snake_case' });

test('the name of a city is that of the joined row, and its table is counted on its own', () => {
  const { sql } = database.select(PLACE).from(warehouses).leftJoin(venues, eq(venues.id, warehouses.venueId)).leftJoin(cities, eq(cities.id, venues.cityId)).toSQL();
  expect(sql).toContain('case when (select count(*) from "rms"."cities") > 1 then "rms"."cities"."name" end');
  expect(sql).toContain('left join "rms"."cities" on "rms"."cities"."id" = "rms"."venues"."city_id"');
});
