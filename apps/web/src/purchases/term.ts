import { formatCalendarDay } from '../lib/format.ts';
import { priceFormTexts as texts } from './texts.ts';

export interface Term {
  /** Both `YYYY-MM-DD`, and both belong to the term. */
  readonly validFrom: string;
  /** Null: without an end. */
  readonly validTo: string | null;
}

/** «с 1 февраля по 30 ноября включительно» */
export function describeTerm({ validFrom, validTo }: Term, today: string): string {
  const first = `${texts.from} ${formatCalendarDay(validFrom, today)}`;
  return validTo === null ? first : `${first} ${texts.to} ${formatCalendarDay(validTo, today)} ${texts.inclusive}`;
}
