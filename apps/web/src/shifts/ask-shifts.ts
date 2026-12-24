import { z } from 'zod';

import { askServer, type ServerAnswer } from '../lib/ask-server.ts';
import { exactNumberSchema } from '../lib/exact-number.ts';
import { PROBLEMS } from './problems.ts';

export type { ExactNumber } from '../lib/exact-number.ts';

const SHIFTS_URL = '/api/shifts';

const shiftSchema = z.object({
  id: z.string(),
  number: z.int(),
  /** Empty until the first sale: only a sale names it. */
  accountingDay: z.iso.date().nullable(),
  openedAt: z.iso.datetime(),
  /** Empty while the shift is going on. */
  closedAt: z.iso.datetime().nullable(),
  receiptCount: z.int(),
  total: exactNumberSchema,
});

const reportSchema = z.object({
  exchange: z.object({
    state: z.enum(['waiting', 'ok', ...PROBLEMS]),
    lastSuccessAt: z.iso.datetime().nullable(),
    nextAttemptAt: z.iso.datetime().nullable(),
  }),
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
