import { dayAt } from '../calendar-day.ts';
import { addDays, dayOf, todayIn } from './local-time.ts';
import type { CashShift, SalesPeriod } from './wire-format.ts';

/** Days of opening, both ends included. */
export interface Period {
  readonly from: string;
  readonly to: string;
}

/** A question names four days more, and together they stay within four weeks. iiko advises a month at most. */
const DAYS_PER_QUESTION = 24;
/**
 * The accounting day of a shift may be the day before its opening or the day after it. So the sales around the period may
 * belong to shifts opened up to two days away. They have to be known, or their sales would go to a wrong shift.
 */
const NEIGHBOUR_DAYS = 2;

/** The older open shifts one by one, then all the days since `since`. */
export function periodsOf(since: string, openShifts: readonly string[], timeZone: string): Period[] {
  const today = todayIn(timeZone);
  const firstDay = dayAt(since, timeZone);
  const forgotten = new Set(openShifts.map((openedAt) => dayAt(openedAt, timeZone)).filter((day) => day < firstDay));
  const periods = [...forgotten].toSorted().map((day): Period => ({ from: day, to: day }));
  for (let from = firstDay; from <= today; from = addDays(from, DAYS_PER_QUESTION)) {
    const last = addDays(from, DAYS_PER_QUESTION - 1);
    periods.push({ from, to: last < today ? last : today });
  }
  return periods;
}

/** Both ends included, as the list of shifts wants it. */
export function listedDays({ from, to }: Period, timeZone: string): Period {
  const [end, today] = [addDays(to, NEIGHBOUR_DAYS), todayIn(timeZone)];
  return { from: addDays(from, -NEIGHBOUR_DAYS), to: end < today ? end : today };
}

/** Accounting days, the end is outside, as the report wants it. */
export function reportedDays({ from, to }: Period): SalesPeriod {
  return { from: addDays(from, -1), to: addDays(to, 2) };
}

export function isOpenedIn({ openDate }: CashShift, { from, to }: Period): boolean {
  const day = dayOf(openDate);
  return day >= from && day <= to;
}
