import { z } from 'zod';

import { askServer, type ServerAnswer } from '../lib/ask-server.ts';
import { exactNumberSchema } from '../lib/exact-number.ts';
import { PROBLEMS } from './problems.ts';

export type { ExactNumber } from '../lib/exact-number.ts';

export const SHIFTS_URL = '/api/shifts';

const costingSchema = z.object({
  /** «calculating»: what the shift is now has no costs yet. */
  state: z.enum(['calculated', 'calculating']),
  /** Of the sales whose cost is known. Null if none is. */
  cost: exactNumberSchema.nullable(),
  /** In percent. */
  foodCost: exactNumberSchema.nullable(),
  revenueWithoutCost: exactNumberSchema,
});
export type Costing = z.infer<typeof costingSchema>;

export const shiftSchema = z.object({
  id: z.string(),
  number: z.int(),
  /** Empty until the first sale: only a sale names it. */
  accountingDay: z.iso.date().nullable(),
  openedAt: z.iso.datetime(),
  /** Empty while the shift is going on. */
  closedAt: z.iso.datetime().nullable(),
  receiptCount: z.int(),
  total: exactNumberSchema,
  /** Not there for somebody who does not see what the dishes cost. */
  costing: costingSchema.optional(),
});

export const exchangeSchema = z.object({
  state: z.enum(['waiting', 'ok', ...PROBLEMS]),
  lastSuccessAt: z.iso.datetime().nullable(),
  nextAttemptAt: z.iso.datetime().nullable(),
});

const reportSchema = z.object({
  exchange: exchangeSchema,
  /** The newest first. */
  shifts: z.array(shiftSchema),
});

export type ShiftsReport = z.infer<typeof reportSchema>;
export type ExchangeReport = ShiftsReport['exchange'];
export type Shift = ShiftsReport['shifts'][number];
export type ShiftsAnswer = ServerAnswer<ShiftsReport>;

export function askShifts(request: typeof fetch): Promise<ShiftsAnswer> {
  return askServer(request, SHIFTS_URL, reportSchema);
}
