import { z } from 'zod';

/** An earlier year is a mistake of the hand: there was no RMS yet. */
const EARLIEST_DAY = '2000-01-01';

export type DayMistake = 'day' | 'oldDay';

/** What is wrong with a day from the calendar of the phone. It is empty while somebody has filled in only a part of it. */
export function findDayMistake(day: string): DayMistake | undefined {
  if (!z.iso.date().safeParse(day).success) return 'day';
  return day < EARLIEST_DAY ? 'oldDay' : undefined;
}
