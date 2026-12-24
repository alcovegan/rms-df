import type { ExactNumber } from './ask-shifts.ts';
import { receiptWords } from './texts.ts';

const RUSSIAN = 'ru-RU';

/** Kopecks only if there are any. */
const money = new Intl.NumberFormat(RUSSIAN, { style: 'currency', currency: 'RUB', trailingZeroDisplay: 'stripIfInteger' });
const whole = new Intl.NumberFormat(RUSSIAN);
// An accounting day has no time, so no time zone may move it.
const dayAndMonth = new Intl.DateTimeFormat(RUSSIAN, { day: 'numeric', month: 'long', timeZone: 'UTC' });
const weekday = new Intl.DateTimeFormat(RUSSIAN, { weekday: 'long', timeZone: 'UTC' });
// Moments are shown by the clock of the reader.
const localTime = new Intl.DateTimeFormat(RUSSIAN, { hour: '2-digit', minute: '2-digit' });
const localDay = new Intl.DateTimeFormat(RUSSIAN, { day: 'numeric', month: 'long' });
const plurals = new Intl.PluralRules(RUSSIAN);

/** Takes the text as it is: Intl reads all of its digits. */
export function formatMoney(total: ExactNumber): string {
  return money.format(total);
}

/** `YYYY-MM-DD` as «22 декабря, вторник», with the year if it is another one. */
export function formatDay(day: string, now: Date): string {
  const date = new Date(day);
  const year = date.getUTCFullYear();
  const yearPart = year === now.getFullYear() ? '' : ` ${year}`;
  return `${dayAndMonth.format(date)}${yearPart}, ${weekday.format(date)}`;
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

export function countReceipts(count: number): string {
  const form = plurals.select(count);
  return `${whole.format(count)}\u00A0${form === 'one' || form === 'few' ? receiptWords[form] : receiptWords.many}`;
}
