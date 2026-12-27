/// <reference lib="esnext.temporal" />

/** The day of a moment on a clock of that time zone, `YYYY-MM-DD`. The zone of the machine has nothing to do with it. */
export function dayAt(moment: string, timeZone: string): string {
  return Temporal.Instant.from(moment).toZonedDateTimeISO(timeZone).toPlainDate().toString();
}

/** Tells which day it is in the venue at that moment. */
export type VenueDay = (moment: Date) => string;

/**
 * The only place that knows where the day of a venue begins. Venues have no time zone of their own yet: all of them live
 * by the clock of the till.
 */
export function createVenueDay(tillTimeZone: string): VenueDay {
  return (moment) => dayAt(moment.toISOString(), tillTimeZone);
}

/** The first moment of a day in the venue. */
export type DayStart = (day: string) => Date;

export function createDayStart(tillTimeZone: string): DayStart {
  return (day) => new Date(Temporal.PlainDate.from(day).toZonedDateTime(tillTimeZone).epochMilliseconds);
}

/** So many days later, or earlier for a number below zero. */
export function addDays(day: string, days: number): string {
  return Temporal.PlainDate.from(day).add({ days }).toString();
}
