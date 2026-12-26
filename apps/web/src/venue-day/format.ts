import { formatCalendarDay, formatTime, localDayOf } from '../lib/format.ts';

/** «19:15», and with its day if the night has gone on into the next one. */
export function formatSaleTime(soldAt: string, day: string): string {
  const own = localDayOf(soldAt);
  return own === day ? formatTime(soldAt) : `${formatCalendarDay(own, day)}, ${formatTime(soldAt)}`;
}
