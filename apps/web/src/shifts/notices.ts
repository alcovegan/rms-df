import type { ExchangeReport } from './ask-shifts.ts';
import { formatMoment } from './format.ts';
import { pageTexts } from './texts.ts';

/** The time of the server may be a little ahead, and an attempt that is due has begun already. */
export function describeNextAttempt({ nextAttemptAt }: ExchangeReport, now: Date): string {
  if (nextAttemptAt === null || new Date(nextAttemptAt) <= now) return pageTexts.triesNow;
  return `${pageTexts.triesAt} ${formatMoment(nextAttemptAt, now)}.`;
}

/** How old the shifts are. Undefined if the till has never answered. */
export function describeUpdate({ lastSuccessAt }: ExchangeReport, now: Date): string | undefined {
  return lastSuccessAt === null ? undefined : `${pageTexts.dataOf} ${formatMoment(lastSuccessAt, now)}`;
}
