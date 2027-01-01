import { z } from 'zod';

import { askServer, type ServerAnswer } from '../lib/ask-server.ts';
import { exactNumberSchema } from '../lib/exact-number.ts';
import { type Memory, PAUSE_MS } from '../lib/use-question.ts';
import { DISH_PROBLEMS } from '../shifts/ask-shift.ts';
import { exchangeSchema } from '../shifts/ask-shifts.ts';
import { unitSchema } from '../stock/units.ts';

/** Null everywhere: nobody knows it, and it is not 0. */
export const figuresSchema = z.object({
  state: z.enum(['calculated', 'calculating']),
  shiftCount: z.int(),
  openShiftCount: z.int(),
  receiptCount: z.int(),
  revenue: exactNumberSchema.nullable(),
  /** Of the same weekday a week before. */
  comparedRevenue: exactNumberSchema.nullable(),
  cost: exactNumberSchema.nullable(),
  foodCost: exactNumberSchema.nullable(),
  revenueWithoutCost: exactNumberSchema.nullable(),
  /** Only of the sales whose cost is known. Below zero less was spent than planned. */
  overspend: exactNumberSchema.nullable(),
  deviation: exactNumberSchema.nullable(),
});
export type Figures = z.infer<typeof figuresSchema>;

export const targetSchema = exactNumberSchema.nullable();

export const causeSchema = z.object({
  stockItemId: z.string(),
  name: z.string(),
  unit: unitSchema,
  contribution: exactNumberSchema,
  averagePrice: exactNumberSchema,
  earlierAveragePrice: exactNumberSchema,
});
export type Cause = z.infer<typeof causeSchema>;

const unknownCostSchema = z.object({
  problem: z.enum(DISH_PROBLEMS),
  revenue: exactNumberSchema,
  dishNames: z.array(z.string()),
  /** What had no price yet, by name. A page that is newer than its server does without. */
  missing: z.array(z.object({ stockItemId: z.string(), name: z.string(), warehouseName: z.string() })).optional(),
});
export type UnknownCost = z.infer<typeof unknownCostSchema>;

const chartDaySchema = figuresSchema.pick({ state: true, revenue: true, foodCost: true, revenueWithoutCost: true, overspend: true }).extend({ day: z.iso.date(), target: targetSchema });
export type ChartDay = z.infer<typeof chartDaySchema>;

const venueSchema = figuresSchema.extend({
  id: z.string(),
  name: z.string(),
  /** A page that is newer than its server does without. */
  cityId: z.string().optional(),
  city: z.string(),
  brandNames: z.array(z.string()),
  hasTill: z.boolean(),
  target: targetSchema,
  /** Whether a target begins before yesterday. A page that is newer than its server does without. */
  hasEarlierTarget: z.boolean().optional(),
  causes: z.array(causeSchema),
  unknownCosts: z.array(unknownCostSchema),
  days: z.array(chartDaySchema),
});
export type MorningVenue = z.infer<typeof venueSchema>;

const groupSchema = figuresSchema.extend({ target: targetSchema });
const partSchema = groupSchema.extend({ id: z.string(), venueIds: z.array(z.string()), days: z.array(chartDaySchema) });

const morningSchema = z.object({
  /** Yesterday in the venues. */
  day: z.iso.date(),
  comparedDay: z.iso.date(),
  exchange: exchangeSchema,
  group: groupSchema,
  /** The largest overspend first. */
  venues: z.array(venueSchema),
  /** The largest overspend first. A page that is newer than its server does without both, and then it shows only the venues. */
  cities: z.array(partSchema.extend({ name: z.string() })).optional(),
  /** One for every set of brands that work together in a venue. */
  brands: z.array(partSchema.extend({ brands: z.array(z.object({ id: z.string(), name: z.string() })) })).optional(),
  /** Shifts that belong to no venue. */
  unassigned: z.object({ shiftCount: z.int(), revenue: exactNumberSchema.nullable() }),
  /** 28 of the whole group, the oldest first. */
  days: z.array(chartDaySchema),
});
export type Morning = z.infer<typeof morningSchema>;

export function askMorning(request: typeof fetch): Promise<ServerAnswer<Morning>> {
  return askServer(request, '/api/morning', morningSchema);
}

/** The page of the target knows from it what the venue is called. */
export const morningMemory: Memory<Morning> = { data: undefined };

const MANY_VENUES = 5;
const PAUSE_OF_MANY_MS = 15_000;

/** Every venue comes with its 28 days, and in a large group that is a lot for the mobile internet and for the server. */
export function pauseOfMorning({ venues }: Pick<Morning, 'venues'>): number {
  return venues.length > MANY_VENUES ? PAUSE_OF_MANY_MS : PAUSE_MS;
}
