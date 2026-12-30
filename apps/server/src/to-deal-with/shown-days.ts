import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { addDays, type VenueDay } from '../calendar-day.ts';
import { readToday } from '../purchases/read-today.ts';

/** Today and the 27 days before it. What is older is told no more. */
const SHOWN_DAYS = 28;

/** The first of the days that people have to deal with. */
export async function readFirstShownDay(transaction: NodePgDatabase, dayOf: VenueDay): Promise<string> {
  return addDays(await readToday(transaction, dayOf), 1 - SHOWN_DAYS);
}
