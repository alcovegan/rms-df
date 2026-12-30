import type { RecordedCount } from '@rms/domain';

/**
 * When each item was counted last after goods had come: ISO 8601 in UTC, or null. A new receipt comes after everything
 * else of its moment, so a count of the same moment is one from before it.
 */
export function findCountsAfter(stockItemIds: readonly string[], counts: Iterable<RecordedCount>, cameAt: Date): Record<string, string | null> {
  const last = new Map<string, Date>();
  for (const { stockItemId, happenedAt } of counts) {
    if (happenedAt > (last.get(stockItemId) ?? cameAt)) last.set(stockItemId, happenedAt);
  }
  return Object.fromEntries(stockItemIds.map((id) => [id, last.get(id)?.toISOString() ?? null]));
}
