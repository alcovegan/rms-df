import { type Decimal, decimal, type Scope, sumOf } from '@rms/domain';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { addDays, type DayStart, type VenueDay } from '../calendar-day.ts';
import type { Database } from '../database/database.ts';
import { tillExchange } from '../database/schema.ts';
import { readToday } from '../purchases/read-today.ts';
import { type OverspentDay, readCauses } from './day-causes.ts';
import { compareOverspends, describeChartDay, describeFigures, lookAtVenue, overspendOfDay, type ShownCause, type ShownChartDay, type ShownFigures } from './day-figures.ts';
import { type DayShift, readDayShifts } from './day-shifts.ts';
import { type BrandsPart, type CityPart, describeBrands, describeCities, describeTogether } from './parts.ts';
import { readUnknownCosts, type UnknownCost } from './unknown-costs.ts';
import { readTargets, readVenues, type Venue } from './venues.ts';

/** The charts show so many days, the last one is yesterday. */
const SHOWN_DAYS = 28;
const DAYS_OF_WEEK = 7;

export interface MorningVenue extends Venue, ShownFigures {
  readonly target: string | null;
  readonly hasEarlierTarget: boolean;
  readonly causes: ShownCause[];
  readonly unknownCosts: UnknownCost[];
  readonly days: ShownChartDay[];
}

export interface Morning {
  readonly day: string;
  readonly comparedDay: string;
  readonly group: ShownFigures & { readonly target: string | null };
  /** The largest overspend first, then those without one by name. */
  readonly venues: MorningVenue[];
  /** In the same order. Every venue is in exactly one city and in exactly one set of brands, so each of both lists adds up to the group. */
  readonly cities: CityPart[];
  readonly brands: BrandsPart[];
  /** Shifts of the day that belong to no venue. They are in no other sum. Only told for the whole group: for a smaller scope there are none. */
  readonly unassigned: { readonly shiftCount: number; readonly revenue: string };
  /** Of all venues together, the oldest first. */
  readonly days: ShownChartDay[];
  /** When the till has answered last, as far as the database knows. */
  readonly lastSuccessAt: string | undefined;
}

export interface MorningReaderOptions extends Pick<Database, 'inSnapshot'> {
  readonly dayOf: VenueDay;
  readonly startOf: DayStart;
}

function textOf(number: Decimal | undefined): string | null {
  return number?.toString() ?? null;
}

async function readAll(transaction: NodePgDatabase, { dayOf, startOf }: MorningReaderOptions, scope: Scope): Promise<Morning> {
  const today = await readToday(transaction, dayOf);
  const day = addDays(today, -1);
  const comparedDay = addDays(day, -DAYS_OF_WEEK);
  const days = Array.from({ length: SHOWN_DAYS }, (_, index) => addDays(day, index + 1 - SHOWN_DAYS));
  const venues = await readVenues(transaction, day, today, scope);
  const targets = await readTargets(transaction, scope);
  const shifts = await readDayShifts(transaction, days, scope);
  const [exchange] = await transaction.select({ lastSuccessAt: tillExchange.lastSuccessAt }).from(tillExchange);

  const byVenue = Map.groupBy(shifts, ({ venueId }) => venueId);
  const looked = venues.map((venue) => {
    const byDay = Map.groupBy(byVenue.get(venue.id) ?? [], ({ accountingDay }) => accountingDay);
    const lookOn = (one: string) => lookAtVenue((byDay.get(one) ?? []).map(({ shift }) => shift), targets.on(venue.id, one));
    const ofDays = new Map(days.map((one) => [one, lookOn(one)] as const));
    const now = ofDays.get(day) ?? lookOn(day);
    return { venue, shifts: byDay.get(day) ?? [], ofDays, now, compared: ofDays.get(comparedDay) ?? lookOn(comparedDay), overspend: overspendOfDay(now) };
  });

  const seen = looked.toSorted(compareOverspends);

  const calculated = seen.filter(({ now }) => now.state === 'calculated');
  const unknownCosts = await readUnknownCosts(
    transaction,
    calculated.flatMap(({ venue, shifts: own }) => own.map(({ shift, versionId }) => ({ venueId: venue.id, versionId, shiftId: shift.id }))),
  );
  const overspent = calculated.flatMap(({ venue, shifts: own, overspend }): (readonly [string, OverspentDay])[] =>
    overspend?.isMoreThan('0') ? [[venue.id, { overspend, shiftIds: own.map(({ shift }) => shift.id) }]] : [],
  );
  const causes = await readCauses(transaction, day, startOf, new Map(overspent));

  const shownDays = { day, comparedDay, days };
  const { days: daysOfGroup, ...group } = describeTogether(seen, shownDays);
  const lost = (byVenue.get(null) ?? []).filter(({ accountingDay }: DayShift) => accountingDay === day);
  return {
    day,
    comparedDay,
    group,
    venues: seen.map(({ venue: { brands: _brands, ...venue }, now, compared, ofDays }) => ({
      ...venue,
      target: textOf(now.target),
      hasEarlierTarget: targets.beginsBefore(venue.id, day),
      ...describeFigures(now, compared),
      causes: causes.get(venue.id) ?? [],
      unknownCosts: unknownCosts.get(venue.id) ?? [],
      days: [...ofDays].map(([one, onDay]) => describeChartDay(one, onDay)),
    })),
    cities: describeCities(seen, shownDays),
    brands: describeBrands(seen, shownDays),
    unassigned: { shiftCount: lost.length, revenue: sumOf(lost.map(({ shift }) => decimal(shift.total))).toString() },
    days: daysOfGroup,
    lastSuccessAt: exchange?.lastSuccessAt?.toISOString(),
  };
}

/** Everything about yesterday in these venues as if there were no others, read at one moment. */
export type ReadMorning = (scope: Scope) => Promise<Morning>;

export function createMorningReader(options: MorningReaderOptions): ReadMorning {
  return (scope) => options.inSnapshot((transaction) => readAll(transaction, options, scope));
}
