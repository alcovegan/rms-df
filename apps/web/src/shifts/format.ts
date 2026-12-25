import { notCostedWords, receiptWords } from './texts.ts';

export { formatCalculatedMoney, formatMoment, formatMoney, formatPercent, formatPortions, formatTime, localDayOf } from '../lib/format.ts';

const RUSSIAN = 'ru-RU';

const whole = new Intl.NumberFormat(RUSSIAN);
// An accounting day has no time, so no time zone may move it.
const dayAndMonth = new Intl.DateTimeFormat(RUSSIAN, { day: 'numeric', month: 'long', timeZone: 'UTC' });
const weekday = new Intl.DateTimeFormat(RUSSIAN, { weekday: 'long', timeZone: 'UTC' });
const plurals = new Intl.PluralRules(RUSSIAN);

/** `YYYY-MM-DD` as «22 декабря, вторник», with the year if it is another one. */
export function formatDay(day: string, now: Date): string {
  const date = new Date(day);
  const year = date.getUTCFullYear();
  const yearPart = year === now.getFullYear() ? '' : ` ${year}`;
  return `${dayAndMonth.format(date)}${yearPart}, ${weekday.format(date)}`;
}

function formOf(count: number): 'one' | 'few' | 'many' {
  const form = plurals.select(count);
  return form === 'one' || form === 'few' ? form : 'many';
}

export function countReceipts(count: number): string {
  return `${whole.format(count)}\u00A0${receiptWords[formOf(count)]}`;
}

/** «Не посчитаны 3 блюда»: the verb changes with the number too. */
export function countNotCosted(count: number): string {
  const { verb, dishes } = notCostedWords[formOf(count)];
  return `${verb} ${whole.format(count)}\u00A0${dishes}`;
}
