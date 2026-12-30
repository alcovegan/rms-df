import type { ExactNumber } from './exact-number.ts';

const RUSSIAN = 'ru-RU';

/** Kopecks only if there are any. */
const money = new Intl.NumberFormat(RUSSIAN, { style: 'currency', currency: 'RUB', trailingZeroDisplay: 'stripIfInteger' });
const moneyWithKopecks = new Intl.NumberFormat(RUSSIAN, { style: 'currency', currency: 'RUB' });
const onePlace = new Intl.NumberFormat(RUSSIAN, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const upToOnePlace = new Intl.NumberFormat(RUSSIAN, { maximumFractionDigits: 1 });
const portions = new Intl.NumberFormat(RUSSIAN, { maximumFractionDigits: 3 });
const plurals = new Intl.PluralRules(RUSSIAN, { maximumFractionDigits: 3 });
// Moments are shown by the clock of the reader.
const localTime = new Intl.DateTimeFormat(RUSSIAN, { hour: '2-digit', minute: '2-digit' });

// A day of the calendar has no time, so no time zone may move it.
const calendarDay = new Intl.DateTimeFormat(RUSSIAN, { day: 'numeric', month: 'long', timeZone: 'UTC' });

/** Takes the text as it is: Intl reads all of its digits. */
export function formatMoney(amount: ExactNumber): string {
  return money.format(amount);
}

/** «619,66 ₽», always with kopecks: a calculated amount that has none would look as if somebody had rounded it. */
export function formatCalculatedMoney(amount: ExactNumber): string {
  return moneyWithKopecks.format(amount);
}

/** «13,8 %», always with one decimal place. */
export function formatPercent(percent: ExactNumber): string {
  return `${onePlace.format(percent)}\u00A0%`;
}

/** «13 %», «27,5 %»: a percentage that somebody has chosen, without a place that they have not typed. */
export function formatPlainPercent(percent: ExactNumber): string {
  return `${upToOnePlace.format(percent)}\u00A0%`;
}

/** After a number: 1 порция, 3 порции, 10 порций, 0,35 порции. */
const portionWords: Readonly<Partial<Record<Intl.LDMLPluralRule, string>>> = { one: 'порция', few: 'порции', many: 'порций', other: 'порции' };

export function formatPortions(count: ExactNumber): string {
  const shown = Number(count);
  return `${portions.format(count)}\u00A0${portionWords[plurals.select(shown)] ?? ''}`;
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

/** «14:05», «24 декабря, 14:05», «24 декабря 2025, 14:05» */
export function formatMoment(iso: string, now: Date): string {
  const isToday = localDayOf(iso) === localDayOf(now.toISOString());
  return isToday ? formatTime(iso) : formatDayAndTime(iso, now);
}

/** «24 декабря 2026, 14:05»: with the year in any case, for a line that is read months later. */
export function formatFullMoment(iso: string): string {
  const day = localDayOf(iso);
  return `${calendarDay.format(new Date(day))} ${Number(day.slice(0, 4))}, ${formatTime(iso)}`;
}

/** `2026-02-01` as «1 февраля», with the year if it is not the one of `today`. */
export function formatCalendarDay(day: string, today: string): string {
  const [year] = day.split('-');
  const shown = calendarDay.format(new Date(day));
  return today.startsWith(`${year}-`) ? shown : `${shown} ${Number(year)}`;
}

/** «24 декабря, 14:05», also if that is today: beside other days a time alone would be a riddle. */
export function formatDayAndTime(iso: string, now: Date): string {
  return `${formatCalendarDay(localDayOf(iso), localDayOf(now.toISOString()))}, ${formatTime(iso)}`;
}
