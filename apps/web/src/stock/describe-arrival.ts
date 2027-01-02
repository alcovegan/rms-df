import { formatCalendarDay, formatDayAndTime, formatTime, localDayOf } from '../lib/format.ts';
import { arrivalTexts as texts, type Removal, removalTexts } from './texts.ts';

const NO_BREAK_SPACE = '\u00A0';
const [MINUTE_MS, HOUR_MS, DAY_MS] = [60_000, 3_600_000, 86_400_000];
const DAYS_OF_YEAR = 365;
/** More names than this would bury what the hint says. */
const MOST_NAMES = 3;
const NAMES_OF_MANY = 2;

const ago = new Intl.RelativeTimeFormat('ru-RU', { numeric: 'always' });

/** By the calendar of the reader: yesterday at 23:59 is a day ago at 00:01. */
function daysBetween(iso: string, now: Date): number {
  return (Date.parse(localDayOf(now.toISOString())) - Date.parse(localDayOf(iso))) / DAY_MS;
}

/** «сегодня в 14:00», «вчера в 22:05», «24 декабря в 10:00» */
function describeWhen(iso: string, now: Date): string {
  const nearDays = [texts.today, texts.yesterday];
  const day = nearDays[daysBetween(iso, now)] ?? describeDay(iso, now);
  return `${day} ${texts.at}${NO_BREAK_SPACE}${formatTime(iso)}`;
}

function describeDay(iso: string, now: Date): string {
  return formatCalendarDay(localDayOf(iso), localDayOf(now.toISOString())).replaceAll(' ', NO_BREAK_SPACE);
}

function describeDistance(iso: string, now: Date): string | undefined {
  const passedMs = now.getTime() - Date.parse(iso);
  if (passedMs < 0) return undefined;
  const days = daysBetween(iso, now);
  if (days >= DAYS_OF_YEAR) return ago.format(-Math.floor(days / DAYS_OF_YEAR), 'year');
  if (days > 1) return ago.format(-days, 'day');
  if (days === 1) return texts.yesterday;
  if (passedMs >= HOUR_MS) return ago.format(-Math.floor(passedMs / HOUR_MS), 'hour');
  return passedMs >= MINUTE_MS ? ago.format(-Math.floor(passedMs / MINUTE_MS), 'minute') : texts.justNow;
}

/**
 * «27 декабря, 08:30, 2 часа назад»: a wrong day is seen at once. `now`: the time of the server. Only the day and the time if
 * nobody knows it, or if the moment has not come yet.
 */
export function describeAgo(iso: string, now: Date | undefined): string {
  const distance = now && describeDistance(iso, now);
  return `${formatDayAndTime(iso, now ?? new Date())}${distance === undefined ? '' : `, ${distance}`}`;
}

/** The names come first, so none of them has to be declined. */
function describeNames(names: readonly string[]): string {
  if (names.length <= MOST_NAMES) return names.join(', ');
  return `${names.slice(0, NAMES_OF_MANY).join(', ')} ${texts.andMore}${NO_BREAK_SPACE}${names.length - NAMES_OF_MANY}`;
}

/** While the time of now is chosen: the goods may have been counted already. */
export function describeRecentCount(names: readonly string[], at: string, now: Date): string {
  return `${describeNames(names)}: ${names.length > 1 ? texts.countedLast : texts.counted} ${describeWhen(at, now)}. ${texts.isItCounted}`;
}

/** The same if there was no count since the opening balance. */
export function describeRecentOpening(names: readonly string[], at: string, now: Date, removal: Removal): string {
  return `${describeNames(names)}: ${names.length > 1 ? texts.openedLast : texts.opened} ${describeWhen(at, now)}. ${texts.ifInOpening} ${removalTexts[removal]} ${texts.ifNotKeepNow}`;
}

/** The typed moment is one from before RMS began to count the items. */
export function describeOpenedLater(groups: readonly { readonly names: readonly string[]; readonly at: string }[], now: Date, removal: Removal): string {
  const begun = groups.map(({ names, at }) => `${describeNames(names)}: ${texts.begun} ${describeWhen(at, now)}, ${texts.cameBefore}.`);
  return `${begun.join(' ')} ${texts.ifInThatOpening} ${removalTexts[removal]} ${texts.ifNotChooseNow}`;
}

/** What the typed moment means for items that were counted: the side of the count decides, and not the minute. */
export function describeSide(side: 'before' | 'after', names: readonly string[], at: string, now: Date): string {
  const [place, result] = side === 'before' ? [texts.beforeCount, texts.staysSame] : [texts.afterCount, texts.addsUp];
  return `${describeNames(names)}: ${place}${names.length > 1 ? `, ${texts.last}` : ''} ${describeWhen(at, now)}, ${result}.`;
}

/** After the recording. Without «сегодня»: the clock of the phone may be wrong. `mayCount`: the person themself can count once more. */
export function describeCountedAfter(iso: string, now: Date, mayCount = true): string {
  return `${texts.countedSince}, ${describeDay(iso, now)} ${texts.at}${NO_BREAK_SPACE}${formatTime(iso)}. ${texts.notIncreased} ${mayCount ? texts.countAgain : texts.askToCount}`;
}
