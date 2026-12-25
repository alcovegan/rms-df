/** The clock of the till. A time from it is written without a zone, as iiko does. */
const TILL_TIME_ZONE = 'Europe/Moscow';
const DAY_MS = 24 * 3_600_000;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_TIME = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d{1,3})?$/;
/** Prints a day as YYYY-MM-DD. */
const calendar = new Intl.DateTimeFormat('sv-SE', { timeZone: TILL_TIME_ZONE, dateStyle: 'short' });

/** Prints a time as YYYY-MM-DD HH:MM:SS. */
const clock = new Intl.DateTimeFormat('sv-SE', { timeZone: TILL_TIME_ZONE, dateStyle: 'short', timeStyle: 'medium' });

export function isDay(value: unknown): value is string {
  if (typeof value !== 'string' || !DAY.test(value)) return false;
  const time = Date.parse(value);
  // February 30 is not refused by every parser, but it comes back as a day of March.
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(value);
}

export function isLocalTime(value: unknown): value is string {
  return typeof value === 'string' && isDay(LOCAL_TIME.exec(value)?.[1]);
}

export function dayOfTill(moment: Date): string {
  return calendar.format(moment);
}

/** As iiko writes it: without a zone, with parts of a second. */
export function timeOfTill(moment: Date): string {
  return `${clock.format(moment).replace(' ', 'T')}.${String(moment.getUTCMilliseconds()).padStart(3, '0')}`;
}

export function addDays(day: string, count: number): string {
  return new Date(Date.parse(day) + count * DAY_MS).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return (Date.parse(to) - Date.parse(from)) / DAY_MS;
}
