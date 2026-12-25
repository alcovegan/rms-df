import type { ExactNumber } from './exact-number.ts';

const RUSSIAN = 'ru-RU';

/** Kopecks only if there are any. */
const money = new Intl.NumberFormat(RUSSIAN, { style: 'currency', currency: 'RUB', trailingZeroDisplay: 'stripIfInteger' });
// Moments are shown by the clock of the reader.
const localTime = new Intl.DateTimeFormat(RUSSIAN, { hour: '2-digit', minute: '2-digit' });
const localDay = new Intl.DateTimeFormat(RUSSIAN, { day: 'numeric', month: 'long' });

// A day of the calendar has no time, so no time zone may move it.
const calendarDay = new Intl.DateTimeFormat(RUSSIAN, { day: 'numeric', month: 'long', timeZone: 'UTC' });

/** Takes the text as it is: Intl reads all of its digits. */
export function formatMoney(amount: ExactNumber): string {
  return money.format(amount);
}

/** Calendar day of a moment where the reader is. */
export function localDayOf(iso: string): string {
  const date = new Date(iso);
  const [year, month, day] = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0'));
  return `${year}-${month}-${day}`;
}

export function formatTime(iso: string): string {
  return localTime.format(new Date(iso));
}

export function formatMoment(iso: string, now: Date): string {
  const isToday = localDayOf(iso) === localDayOf(now.toISOString());
  return isToday ? formatTime(iso) : `${localDay.format(new Date(iso))}, ${formatTime(iso)}`;
}

/** `2026-02-01` as «1 февраля», with the year if it is not the one of `today`. */
export function formatCalendarDay(day: string, today: string): string {
  const [year] = day.split('-');
  const shown = calendarDay.format(new Date(day));
  return today.startsWith(`${year}-`) ? shown : `${shown} ${Number(year)}`;
}
