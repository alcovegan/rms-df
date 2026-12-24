import type { ExchangeReport } from './ask-shifts.ts';
import { formatMoment } from './format.ts';
import { isProblem } from './problems.ts';
import { emptyTexts, pageTexts } from './texts.ts';

/** The time of the server may be a little ahead, and an attempt that is due has begun already. */
export function describeNextAttempt({ nextAttemptAt }: ExchangeReport, now: Date): string {
  if (nextAttemptAt === null || new Date(nextAttemptAt) <= now) return pageTexts.triesNow;
  return `${pageTexts.triesAt} ${formatMoment(nextAttemptAt, now)}.`;
}

/** Why there are no shifts on the page. */
export function chooseEmptyText({ state, nextAttemptAt }: ExchangeReport): keyof typeof emptyTexts {
  if (state === 'not_saved') return 'notSaved';
  if (isProblem(state)) return 'trouble';
  return state === 'waiting' && nextAttemptAt !== null ? 'postponed' : state;
}

/** How old the shifts are. Undefined if the till has never answered. */
export function describeUpdate({ lastSuccessAt }: ExchangeReport, now: Date): string | undefined {
  return lastSuccessAt === null ? undefined : `${pageTexts.dataOf} ${formatMoment(lastSuccessAt, now)}`;
}
