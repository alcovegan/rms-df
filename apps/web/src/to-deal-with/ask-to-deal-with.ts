import { z } from 'zod';

import { askServer, type ServerAnswer } from '../lib/ask-server.ts';
import { exactNumberSchema } from '../lib/exact-number.ts';
import { type Memory, pauseOfList } from '../lib/use-question.ts';
import { unitSchema } from '../stock/units.ts';

/** An item in a warehouse. */
const placeSchema = z.object({
  warehouseId: z.string(),
  warehouseName: z.string(),
  /** Null for a warehouse of the whole group. */
  venueName: z.string().nullable(),
  stockItemId: z.string(),
  name: z.string(),
  unit: unitSchema,
});

const priceRiseSchema = placeSchema.extend({
  /** Of the receipt right before the rise. */
  earlierPrice: exactNumberSchema,
  /** Of the last receipt. */
  price: exactNumberSchema,
  percent: exactNumberSchema,
  /** So much less the receipts of the rise would have cost at the earlier price. */
  extraCost: exactNumberSchema,
  since: z.iso.datetime(),
  /** How many belong to the rise. */
  receipts: z.int(),
  lastReceiptId: z.string(),
  supplierName: z.string().nullable(),
});
export type PriceRise = z.infer<typeof priceRiseSchema>;

const belowZeroSchema = placeSchema.extend({ kind: z.enum(['goods', 'preparation']), quantity: exactNumberSchema });
export type BelowZero = z.infer<typeof belowZeroSchema>;

const unknownDishesSchema = z.object({
  /** Null if RMS does not know the till. */
  pointOfSaleName: z.string().nullable(),
  venueId: z.string().nullable(),
  venueName: z.string().nullable(),
  /** The largest revenue first. A code or a name is empty if the till has told none. */
  dishes: z.array(z.object({ dishCode: z.string(), dishName: z.string(), quantity: exactNumberSchema })),
  sum: exactNumberSchema,
  /** The last day with such a sale. */
  lastDay: z.iso.date(),
});
export type UnknownDishes = z.infer<typeof unknownDishesSchema>;

const toDealWithSchema = z.object({
  /** The largest money first. */
  priceRises: z.array(priceRiseSchema),
  /** By name. */
  belowZero: z.array(belowZeroSchema),
  unknownDishes: z.array(unknownDishesSchema),
});
export interface ToDealWith extends z.infer<typeof toDealWithSchema> {
  /** The review that was recorded before this was asked, so nothing of it can be in the list any more. */
  readonly askedAfter?: string | undefined;
}

export async function askToDealWith(request: typeof fetch, askedAfter?: string): Promise<ServerAnswer<ToDealWith>> {
  const answer = await askServer(request, '/api/to-deal-with', toDealWithSchema);
  return answer.state === 'answered' ? { state: 'answered', data: { ...answer.data, askedAfter } } : answer;
}

/** The card of the morning screen and the list of the dearer goods show the same. */
export const toDealWithMemory: Memory<ToDealWith> = { data: undefined };

export function pauseOfToDealWith({ priceRises, belowZero, unknownDishes }: ToDealWith): number {
  return pauseOfList(priceRises.length + belowZero.length + unknownDishes.length);
}
