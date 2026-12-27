import { findDayMistake } from '../forms/entered-day.ts';
import type { CountedItem } from './ask-counted-items.ts';
import type { EnteredDocument } from './entered-document.ts';

/* When the goods of a receipt came, and whether they were counted already. */

const HOUR_MS = 3_600_000;
/** Whoever counts on Friday evening and records on Monday morning is still warned. */
const RECENT_MS = 72 * HOUR_MS;
const DAY_LENGTH = 'YYYY-MM-DD'.length;

/** ISO 8601 in UTC for `2026-12-27T08:30` by the clock on the wall of the reader. Undefined while it is not complete. */
export function readMoment(cameAt: string | undefined): string | undefined {
  const moment = new Date(cameAt ?? '');
  return Number.isNaN(moment.getTime()) ? undefined : moment.toISOString();
}

/** `old`: a year that nobody can mean. `ahead`: it has not come yet. */
export type MomentMistake = 'missing' | 'old' | 'ahead';

/** `now`: the time of the server. As long as nobody knows it, nobody can tell what is ahead. */
export function findMomentMistake({ isEarlier, cameAt }: Pick<EnteredDocument, 'isEarlier' | 'cameAt'>, now: Date | undefined): MomentMistake | undefined {
  if (!isEarlier) return undefined;
  const moment = readMoment(cameAt);
  if (cameAt === undefined || moment === undefined) return 'missing';
  if (findDayMistake(cameAt.slice(0, DAY_LENGTH)) === 'oldDay') return 'old';
  return now && Date.parse(moment) > now.getTime() ? 'ahead' : undefined;
}

/** Items to which the same has happened. */
export interface TouchedItems {
  readonly itemIds: readonly string[];
  /** ISO 8601 in UTC. Of several items the last moment. */
  readonly at: string;
}

function together(touched: readonly (readonly [itemId: string, at: string])[]): TouchedItems | undefined {
  const at = touched.map(([, moment]) => moment).toSorted((one, other) => Date.parse(one) - Date.parse(other)).at(-1);
  return at === undefined ? undefined : { itemIds: touched.map(([itemId]) => itemId), at };
}

export interface RecentItems {
  readonly counted?: TouchedItems;
  readonly opened?: TouchedItems;
}

/**
 * What was counted or opened so lately that the goods may be in it already. Of the two the one that happened last decides.
 * Every item of `itemIds` stands there once.
 */
export function findRecent(itemIds: readonly string[], items: readonly CountedItem[], now: Date): RecentItems {
  const byId = new Map(items.map((item) => [item.stockItemId, item]));
  const isRecent = (at: string): boolean => now.getTime() - Date.parse(at) <= RECENT_MS;
  const counted: [string, string][] = [];
  const opened: [string, string][] = [];
  for (const itemId of itemIds) {
    const { openedAt = null, lastCountedAt = null } = byId.get(itemId) ?? {};
    if (lastCountedAt !== null && (openedAt === null || Date.parse(lastCountedAt) >= Date.parse(openedAt))) {
      if (isRecent(lastCountedAt)) counted.push([itemId, lastCountedAt]);
    } else if (openedAt !== null && isRecent(openedAt)) opened.push([itemId, openedAt]);
  }
  const [allCounted, allOpened] = [together(counted), together(opened)];
  return { ...(allCounted && { counted: allCounted }), ...(allOpened && { opened: allOpened }) };
}

/** What was in the opening balance already when the goods came, one group for every moment. */
function findOpenedLater(itemIds: readonly string[], items: readonly CountedItem[], moment: string): TouchedItems[] {
  const openedAt = new Map(items.map((item) => [item.stockItemId, item.openedAt]));
  const later = itemIds.flatMap((itemId) => {
    const at = openedAt.get(itemId);
    return at && Date.parse(at) >= Date.parse(moment) ? [{ itemId, at }] : [];
  });
  return [...Map.groupBy(later, ({ at }) => at)].map(([at, own]) => ({ itemIds: own.map(({ itemId }) => itemId), at }));
}

/** Whatever keeps the receipt from being sent because of its moment. */
export interface ArrivalMistakes {
  readonly moment?: MomentMistake | undefined;
  readonly openedLater: readonly TouchedItems[];
}

export function findArrivalMistakes(
  entered: Pick<EnteredDocument, 'isEarlier' | 'cameAt' | 'lines'>,
  items: readonly CountedItem[],
  now: Date | undefined,
): ArrivalMistakes {
  const mistake = findMomentMistake(entered, now);
  const moment = entered.isEarlier && mistake === undefined ? readMoment(entered.cameAt) : undefined;
  return { moment: mistake, openedLater: moment === undefined ? [] : findOpenedLater(itemsInLines(entered), items, moment) };
}

/** Counted items by the side of their last count on which the typed moment is. */
export interface CountSides {
  readonly before?: TouchedItems;
  readonly after?: TouchedItems;
}

/**
 * Whatever happened before a count is in the counted quantity, and whatever happened after it is added. An old count matters
 * only to goods from before it. Nothing is told as long as the moment is wrong, or of an item that was opened later.
 */
export function findSides(entered: Pick<EnteredDocument, 'isEarlier' | 'cameAt' | 'lines'>, items: readonly CountedItem[], now: Date): CountSides {
  const mistakes = findArrivalMistakes(entered, items, now);
  const moment = entered.isEarlier && mistakes.moment === undefined ? readMoment(entered.cameAt) : undefined;
  if (moment === undefined) return {};
  const countedAt = new Map(items.map((item) => [item.stockItemId, item.lastCountedAt]));
  const openedLater = new Set(mistakes.openedLater.flatMap(({ itemIds }) => itemIds));
  const counted = itemsInLines(entered).flatMap((itemId): [string, string][] => {
    const at = countedAt.get(itemId);
    return at && !openedLater.has(itemId) ? [[itemId, at]] : [];
  });
  const isBefore = (at: string): boolean => Date.parse(moment) < Date.parse(at);
  const before = together(counted.filter(([, at]) => isBefore(at)));
  // Of the same moment the receipt comes last: it is recorded only now.
  const after = together(counted.filter(([, at]) => !isBefore(at) && now.getTime() - Date.parse(at) <= RECENT_MS));
  return { ...(before && { before }), ...(after && { after }) };
}

/** Everything that somebody has chosen, once, also if it stands in two lines. */
export function itemsInLines({ lines }: Pick<EnteredDocument, 'lines'>): string[] {
  return [...new Set(lines.map(({ stockItemId }) => stockItemId).filter((id) => id !== ''))];
}
