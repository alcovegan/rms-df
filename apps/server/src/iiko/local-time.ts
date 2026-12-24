/// <reference lib="esnext.temporal" />

/*
 * iiko writes the clock of the place where the till stands, without a zone. Nothing here may depend on the zone of the
 * machine RMS works on.
 */

/** Throws if there is no such time. */
export function toUtc(localTime: string, timeZone: string): string {
  return Temporal.PlainDateTime.from(localTime).toZonedDateTime(timeZone).toInstant().toString({ fractionalSecondDigits: 3 });
}

export function todayIn(timeZone: string): string {
  return Temporal.Instant.fromEpochMilliseconds(Date.now()).toZonedDateTimeISO(timeZone).toPlainDate().toString();
}

export function addDays(day: string, days: number): string {
  return Temporal.PlainDate.from(day).add({ days }).toString();
}

export function dayOf(localTime: string): string {
  return Temporal.PlainDateTime.from(localTime).toPlainDate().toString();
}
