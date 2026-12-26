import type { VenueDay } from '../calendar-day.ts';
import { readClock } from '../database/database.ts';

/** Which day it is in the venue, by the clock of the database at this very moment, also in the middle of a transaction. */
export async function readToday(database: Parameters<typeof readClock>[0], dayOf: VenueDay): Promise<string> {
  return dayOf(new Date(await readClock(database)));
}
