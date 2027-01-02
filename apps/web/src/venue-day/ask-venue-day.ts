import { z } from 'zod';

import { askServer, type ServerAnswer } from '../lib/ask-server.ts';
import { exactNumberSchema } from '../lib/exact-number.ts';
import { causeSchema, figuresSchema, targetSchema } from '../morning/ask-morning.ts';
import { DISH_PROBLEMS, soldDishSchema, takenItemSchema } from '../shifts/ask-shift.ts';
import { shiftSchema } from '../shifts/ask-shifts.ts';
import { unitSchema } from '../stock/units.ts';

const dayDishSchema = soldDishSchema.extend({
  // Here the costs are never left out: the whole day is about them.
  cost: exactNumberSchema.nullable(),
  foodCost: exactNumberSchema.nullable(),
  problem: z.enum(DISH_PROBLEMS).nullable(),
  overspend: exactNumberSchema.nullable(),
});
export type DayDish = z.infer<typeof dayDishSchema>;

const documentSchema = z.object({
  id: z.string(),
  kind: z.enum(['goods_receipt', 'stocktake', 'cooking']),
  happenedAt: z.iso.datetime(),
  userName: z.string(),
  quantity: exactNumberSchema,
  /** Null for a cooking: nobody has written one. */
  price: exactNumberSchema.nullable(),
  /** What has gone into a cooking. */
  ingredients: z.array(z.object({ name: z.string(), unit: unitSchema, quantity: exactNumberSchema })),
});
export type BroughtDocument = z.infer<typeof documentSchema>;

const dayItemSchema = takenItemSchema.extend({
  cost: exactNumberSchema,
  averagePrice: exactNumberSchema,
  /** Not there for somebody who does not see the receipts, and neither is the next one. */
  documents: z.array(documentSchema).optional(),
  hasEarlierDocuments: z.boolean().optional(),
});
export type DayItem = z.infer<typeof dayItemSchema>;

const venueDaySchema = figuresSchema.extend({
  venue: z.object({ id: z.string(), name: z.string() }),
  day: z.iso.date(),
  target: targetSchema,
  causes: z.array(causeSchema),
  /** In the order of opening. */
  shifts: z.array(shiftSchema),
  /** The largest sum first. */
  dishes: z.array(dayDishSchema),
  /** The largest cost first. */
  items: z.array(dayItemSchema),
});
export type VenueDay = z.infer<typeof venueDaySchema>;

const salesSchema = z.object({
  count: z.int(),
  /** The newest first, not always all of them. */
  sales: z.array(
    z.object({
      shiftId: z.string(),
      shiftNumber: z.int(),
      soldAt: z.iso.datetime(),
      receiptNumbers: z.array(z.int()),
      quantity: exactNumberSchema,
      sum: exactNumberSchema,
      cost: exactNumberSchema.nullable(),
    }),
  ),
});
export type DishSales = z.infer<typeof salesSchema>;

function addressOf(venueId: string, day: string): string {
  return `/api/venues/${encodeURIComponent(venueId)}/days/${encodeURIComponent(day)}`;
}

/** Null if there is no such venue or no such day. */
export function askVenueDay(request: typeof fetch, venueId: string, day: string): Promise<ServerAnswer<VenueDay | null>> {
  return askServer(request, addressOf(venueId, day), venueDaySchema.nullable(), { whenNotFound: null });
}

/** What the till has not told is left out of the question. */
export function askDishSales(request: typeof fetch, venueId: string, day: string, { dishCode, dishName }: Pick<DayDish, 'dishCode' | 'dishName'>): Promise<ServerAnswer<DishSales>> {
  const dish = new URLSearchParams({ ...(dishCode !== null && { dishCode }), ...(dishName !== null && { dishName }) });
  return askServer(request, `${addressOf(venueId, day)}/sales?${dish.toString()}`, salesSchema);
}
