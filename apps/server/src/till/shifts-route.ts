import type { Scope } from '@rms/domain';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { QUESTION_ERRORS } from '../api-errors.ts';
import { reasonOf } from '../logging.ts';
import { costingSchema } from '../sales/costing-schema.ts';
import { withoutCosting } from '../sales/shift-details.ts';
import { scopeOf, sees } from '../users/identify-user.ts';
import { EXCHANGE_STATES, type ExchangeReport } from './exchange.ts';
import type { LoadedShifts } from './shift-store.ts';

const exactNumberSchema = z.string().regex(/^-?\d+(\.\d+)?$/);

export const shiftSchema = z
  .object({
    id: z.uuid(),
    number: z.int(),
    accountingDay: z.iso.date().nullable().describe('Set by the till. Empty until the first sale'),
    openedAt: z.iso.datetime(),
    closedAt: z.iso.datetime().nullable().describe('Empty while the shift is going on'),
    receiptCount: z.int().min(0),
    total: exactNumberSchema.describe('Roubles, an exact number as text'),
    costing: costingSchema.optional().describe('The server always sends it to whoever sees costs, and leaves it out for the others'),
  })
  .meta({ id: 'Shift' });

export const exchangeSchema = z.object({
  state: z.enum(EXCHANGE_STATES).describe('How the last attempt has ended'),
  lastSuccessAt: z.iso.datetime().nullable(),
  nextAttemptAt: z.iso.datetime().nullable(),
});

/** `loadedAt`: the last success that the database remembers. After a restart the exchange itself does not know it yet. */
export function describeExchange({ state, lastSuccessAt, nextAttemptAt }: ExchangeReport, loadedAt: string | undefined): z.input<typeof exchangeSchema> {
  return { state, lastSuccessAt: lastSuccessAt ?? loadedAt ?? null, nextAttemptAt };
}

const shiftsReportSchema = z
  .object({
    exchange: exchangeSchema,
    shifts: z.array(shiftSchema).describe('The newest first'),
  })
  .meta({ id: 'ShiftsReport' });

export interface ShiftsRouteOptions {
  /** Rejects in a few seconds if the database does not answer. */
  readonly readShifts: (scope: Scope) => Promise<LoadedShifts>;
  readonly readExchangeReport: () => ExchangeReport;
}

export const shiftsRoute: FastifyPluginAsyncZod<ShiftsRouteOptions> = async (app, { readShifts, readExchangeReport }) => {
  app.get(
    '/api/shifts',
    {
      config: { access: { section: 'sales_and_shifts', level: 'sees', place: 'venues' } },
      schema: {
        summary: 'Shifts of the venues of the person loaded from the till, and how the exchange with it is doing',
        response: { 200: shiftsReportSchema, ...QUESTION_ERRORS },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'no-store');
      // Before the shifts: they may be newer than the report says, but not older.
      const report = readExchangeReport();
      try {
        const loaded = await readShifts(scopeOf(request));
        const shifts = sees(request, 'cost') ? [...loaded.shifts] : loaded.shifts.map(withoutCosting);
        return { exchange: describeExchange(report, loaded.lastSuccessAt), shifts };
      } catch (error) {
        request.log.warn({ reason: reasonOf(error) }, 'the database is unavailable');
        return reply.code(503).send({ error: 'database_unavailable' });
      }
    },
  );
};
