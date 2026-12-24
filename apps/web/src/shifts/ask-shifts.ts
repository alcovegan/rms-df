import { z } from 'zod';

import { askServer, type ServerAnswer } from '../lib/ask-server.ts';
import { TILL_PROBLEMS } from './till-problems.ts';

const SHIFTS_URL = '/api/shifts';

const EXACT_NUMBER = /^-?\d+(\.\d+)?$/;
/** Text of an exact number: a number of JavaScript could lose a kopeck. */
export type ExactNumber = `${number}`;
const exactNumberSchema = z.custom<ExactNumber>((value) => typeof value === 'string' && EXACT_NUMBER.test(value));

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
    state: z.enum(['waiting', 'ok', ...TILL_PROBLEMS]),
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
