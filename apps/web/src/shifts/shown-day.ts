import type { Shift } from './ask-shifts.ts';
import { formatDay, localDayOf } from './format.ts';

/** The accounting day. Until the first sale the till does not say which one it is. */
export function shownDayOf({ accountingDay, openedAt }: Pick<Shift, 'accountingDay' | 'openedAt'>, now: Date): string {
  return formatDay(accountingDay ?? localDayOf(openedAt), now);
}
