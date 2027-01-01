import { z } from 'zod';

import { askServer, type ServerAnswer } from '../lib/ask-server.ts';
import { exactNumberSchema } from '../lib/exact-number.ts';
import { type Memory, pauseOfList, type QuestionView } from '../lib/use-question.ts';
import { placeSchema } from '../reviews/place.ts';
import { unitSchema } from '../stock/units.ts';

const surplusSchema = z.object({ quantity: exactNumberSchema, at: z.iso.datetime() }).nullable();

const shortageSchema = z.object({
  /** The last count that it was found by. */
  countId: z.string(),
  stockItemId: z.string(),
  name: z.string(),
  unit: unitSchema,
  /** So much is missing. */
  quantity: exactNumberSchema,
  cost: exactNumberSchema,
  countedAt: z.iso.datetime(),
  userName: z.string(),
  /** `isFirst`: nobody had counted the item before. */
  since: z.object({ at: z.iso.datetime(), isFirst: z.boolean() }),
  previousSurplus: surplusSchema,
  /** Of the counts right after it. A page that is newer than its server does without this and the next one. */
  nextSurplus: surplusSchema.optional(),
  /** How many counts were put together. */
  countsTogether: z.int().optional(),
  /** Somebody has reviewed it, and then something came late. */
  reviewedBefore: z.object({ quantity: exactNumberSchema, userName: z.string(), at: z.iso.datetime() }).nullable(),
});
export type Shortage = z.infer<typeof shortageSchema>;

const warehouseSchema = placeSchema.extend({ cost: exactNumberSchema, items: z.array(shortageSchema) });
export type WarehouseShortages = z.infer<typeof warehouseSchema>;

const shortagesSchema = z.object({
  cost: exactNumberSchema,
  /** Null if nobody has ever counted. */
  lastCountAt: z.iso.datetime().nullable(),
  /** Of each venue in which somebody has ever counted. Null: of the warehouses of the whole group. A page that is newer than its server does without. */
  lastCounts: z.array(z.object({ venueId: z.string().nullable(), at: z.iso.datetime() })).optional(),
  /** The largest money first, and so are their items. */
  warehouses: z.array(warehouseSchema),
});
export interface Shortages extends z.infer<typeof shortagesSchema> {
  /** The review that was recorded before this was asked, so nothing of it can be in the list any more. */
  readonly askedAfter?: string | undefined;
}

export async function askShortages(request: typeof fetch, askedAfter?: string): Promise<ServerAnswer<Shortages>> {
  const answer = await askServer(request, '/api/shortages', shortagesSchema);
  return answer.state === 'answered' ? { state: 'answered', data: { ...answer.data, askedAfter } } : answer;
}

/** Whether RMS has said that nothing is missing, or that everything was reviewed. An answer that may be outdated says nothing. */
export function isNothingMissing({ state, data }: Pick<QuestionView<Pick<Shortages, 'warehouses'>>, 'state' | 'data'>): boolean {
  return data !== undefined && data.warehouses.length === 0 && state !== 'server-down' && state !== 'database-down';
}

/** The card of the morning screen and the list show the same. */
export const shortagesMemory: Memory<Shortages> = { data: undefined };

export function pauseOfShortages({ warehouses }: Pick<Shortages, 'warehouses'>): number {
  return pauseOfList(warehouses.reduce((count, { items }) => count + items.length, 0));
}
