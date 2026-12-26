import { formatCalendarDay } from '../lib/format.ts';
import { priceFormTexts as texts } from './texts.ts';

export interface Term {
  /** Both `YYYY-MM-DD`, and both belong to the term. */
  readonly validFrom: string;
  /** Null: without an end. */
  readonly validTo: string | null;
}

/** A line must not end between the day and its month. */
export function formatDay(day: string, today: string): string {
  return formatCalendarDay(day, today).replaceAll(' ', '\u00A0');
}

/** «с 1 февраля по 30 ноября включительно» */
export function describeTerm({ validFrom, validTo }: Term, today: string): string {
  const first = `${texts.from}\u00A0${formatDay(validFrom, today)}`;
  return validTo === null ? first : `${first} ${texts.to}\u00A0${formatDay(validTo, today)} ${texts.inclusive}`;
}
