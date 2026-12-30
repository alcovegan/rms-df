import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { addDays, type DayStart, type VenueDay } from '../calendar-day.ts';
import { readToday } from '../purchases/read-today.ts';

/** Today and the 27 days before it. What is older is told no more. */
const SHOWN_DAYS = 28;

export interface VenueClock {
  readonly dayOf: VenueDay;
  readonly startOf: DayStart;
}

export interface FirstShown {
  readonly day: string;
  readonly moment: Date;
}

/** The first of the days that people have to deal with. Once for one answer: the clock of the database goes on. */
export async function readFirstShown(transaction: NodePgDatabase, { dayOf, startOf }: VenueClock): Promise<FirstShown> {
  const day = addDays(await readToday(transaction, dayOf), 1 - SHOWN_DAYS);
  return { day, moment: startOf(day) };
}
