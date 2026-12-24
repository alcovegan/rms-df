/// <reference lib="esnext.temporal" />

/*
 * iiko writes the clock of the place where the till stands, without a zone. Nothing here may depend on the zone of the
 * machine RMS works on.
 */

/**
 * Throws if there is no such time. When the clocks are set back in autumn, one hour comes twice: `reading` tells which of
 * them is meant.
 */
export function toUtc(localTime: string, timeZone: string, reading: 'earlier' | 'later' = 'earlier'): string {
  // A time that the spring change skips does not exist on any clock. The usual reading moves it on by the change.
  const time = Temporal.PlainDateTime.from(localTime);
  const [earlier, later] = [time.toZonedDateTime(timeZone, { disambiguation: 'earlier' }), time.toZonedDateTime(timeZone, { disambiguation: 'later' })];
  const isRepeated = earlier.toPlainDateTime().equals(time);
  const moment = isRepeated && reading === 'earlier' ? earlier : later;
  return moment.toInstant().toString({ fractionalSecondDigits: 3 });
}

/** The end of something that began at `openedAt`. It cannot be earlier, so then the later reading of the hour is meant. */
export function toUtcAfter(openedAt: string, localTime: string, timeZone: string): string {
  const usual = toUtc(localTime, timeZone);
  return usual < openedAt ? toUtc(localTime, timeZone, 'later') : usual;
}

/** The day of a moment on the clock of the till. */
export function dayAt(moment: string, timeZone: string): string {
  return Temporal.Instant.from(moment).toZonedDateTimeISO(timeZone).toPlainDate().toString();
}

export function todayIn(timeZone: string): string {
  return dayAt(new Date().toISOString(), timeZone);
}

export function addDays(day: string, days: number): string {
  return Temporal.PlainDate.from(day).add({ days }).toString();
}

export function dayOf(localTime: string): string {
  return Temporal.PlainDateTime.from(localTime).toPlainDate().toString();
}
