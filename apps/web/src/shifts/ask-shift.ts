import { z } from 'zod';

import { askServer, type ServerAnswer } from '../lib/ask-server.ts';
import { exactNumberSchema } from '../lib/exact-number.ts';
import { unitSchema } from '../stock/units.ts';
import { SHIFTS_URL, shiftSchema } from './ask-shifts.ts';
import { hasSameNumbers } from './same-numbers.ts';

/** Why nobody knows what a dish has cost. Every one of them needs something else to be done. */
export const DISH_PROBLEMS = ['unmatched', 'no_recipe', 'no_warehouse', 'no_price_yet'] as const;
export type DishProblem = (typeof DISH_PROBLEMS)[number];

const missingItemSchema = z.object({ stockItemId: z.string(), name: z.string() });
export const soldDishSchema = z.object({
  dishCode: z.string().nullable(),
  /** As the till calls it. */
  dishName: z.string().nullable(),
  /** Portions. */
  quantity: exactNumberSchema,
  sum: exactNumberSchema,
  /** Not there for somebody who does not see what the dishes cost, like the next two and `missing`. */
  cost: exactNumberSchema.nullish(),
  foodCost: exactNumberSchema.nullish(),
  problem: z.enum(DISH_PROBLEMS).nullish(),
  /** Ingredients that had no price yet when a part of the portions was sold. A page that is newer than its server does without. */
  missing: z.array(missingItemSchema).optional(),
});
export const takenItemSchema = z.object({
  stockItemId: z.string(),
  name: z.string(),
  unit: unitSchema,
  quantity: exactNumberSchema,
  /** See above. */
  cost: exactNumberSchema.optional(),
});
const versionSchema = z.object({ version: z.int(), loadedAt: z.iso.datetime(), receiptCount: z.int(), total: exactNumberSchema });

const shiftDetailsSchema = shiftSchema.extend({
  /** Null if nobody has written down where this till works. */
  pointOfSale: z.object({ name: z.string(), warehouseName: z.string(), venueId: z.string().nullish() }).nullable(),
  /** The largest sum first. */
  dishes: z.array(soldDishSchema),
  /** By name. */
  taken: z.array(takenItemSchema),
  /** The newest first. */
  versions: z.array(versionSchema),
});

export type ShiftDetails = z.infer<typeof shiftDetailsSchema>;
export type SoldDish = z.infer<typeof soldDishSchema>;
export type MissingItem = z.infer<typeof missingItemSchema>;
export type TakenItem = z.infer<typeof takenItemSchema>;
export type ShiftVersion = z.infer<typeof versionSchema>;

/** Null if there is no such shift. */
export function askShift(request: typeof fetch, id: string): Promise<ServerAnswer<ShiftDetails | null>> {
  return askServer(request, `${SHIFTS_URL}/${encodeURIComponent(id)}`, shiftDetailsSchema.nullable(), { whenNotFound: null });
}

export interface ShiftCorrection {
  readonly at: string;
  /** What was there until then. */
  readonly previousTotal: ShiftVersion['total'];
  readonly previousReceiptCount: number;
  /** The till has changed something else than the sum and the number of receipts. */
  readonly isSameInNumbers?: true;
}

/** Every version after the first one is a correction of the till. The newest first. */
export function findCorrections(versions: readonly ShiftVersion[]): ShiftCorrection[] {
  return versions.flatMap((version, index) => {
    const previous = versions[index + 1];
    if (!previous) return [];
    const correction = { at: version.loadedAt, previousTotal: previous.total, previousReceiptCount: previous.receiptCount };
    return [hasSameNumbers(version, previous) ? { ...correction, isSameInNumbers: true } : correction];
  });
}
