import { z } from 'zod';

import { askServer, type ServerAnswer } from '../lib/ask-server.ts';

const countedItemSchema = z.object({
  stockItemId: z.string(),
  /** The moment of the opening balance. */
  openedAt: z.iso.datetime().nullable(),
  lastCountedAt: z.iso.datetime().nullable(),
});
const countedItemsSchema = z.object({ now: z.iso.datetime(), items: z.array(countedItemSchema) });

/** When an item was opened and counted last. The server does not tell how much of it there was. */
export type CountedItem = z.infer<typeof countedItemSchema>;

export interface CountedItems {
  readonly warehouseId: string;
  readonly items: readonly CountedItem[];
  /** By how much the clock of the server is ahead of the one of this phone, which may be wrong by hours. */
  readonly serverIsAheadMs: number;
}

/** Without a warehouse there is nothing to ask about. */
export async function askCountedItems(request: typeof fetch, warehouseId: string): Promise<ServerAnswer<CountedItems>> {
  if (warehouseId === '') return { state: 'answered', data: { warehouseId, items: [], serverIsAheadMs: 0 } };
  // The moment of the question and not of the answer: a slow answer must not make the future out of this very minute.
  const askedAt = Date.now();
  const answer = await askServer(request, `/api/warehouses/${encodeURIComponent(warehouseId)}/counted-items`, countedItemsSchema);
  if (answer.state !== 'answered') return answer;
  const { now, items } = answer.data;
  return { state: 'answered', data: { warehouseId, items, serverIsAheadMs: Date.parse(now) - askedAt } };
}

/** What time it is now by the clock of the server. */
export function serverTime({ serverIsAheadMs }: Pick<CountedItems, 'serverIsAheadMs'>): Date {
  return new Date(Date.now() + serverIsAheadMs);
}
