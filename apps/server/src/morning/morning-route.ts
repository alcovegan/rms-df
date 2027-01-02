import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { answerDatabaseFailure, READING_ERRORS } from '../api-errors.ts';
import { addQuestion } from '../question-route.ts';
import { daySchema, idSchema } from '../stock/document-body.ts';
import type { ExchangeReport } from '../till/exchange.ts';
import { describeExchange } from '../till/shifts-route.ts';
import { scopeOf, viewOf } from '../users/identify-user.ts';
import type { ReadMorning } from './morning-reader.ts';
import { dishSalesSchema, morningSchema, venueDaySchema } from './morning-schemas.ts';
import type { DayAnswer, VenueDayReader } from './venue-day-reader.ts';

export interface MorningRouteOptions extends VenueDayReader {
  readonly readMorning: ReadMorning;
  readonly readExchangeReport: () => ExchangeReport;
}

const SEES_COSTS = { section: 'cost', level: 'sees', place: 'venues' } as const;
/** Nobody has sold anything here before, and a week before the first days of all there are none in PostgreSQL. */
const EARLIEST_DAY = '2000-01-01';
const dayParams = z.object({
  id: idSchema,
  day: daySchema.refine((day) => day >= EARLIEST_DAY).describe('An accounting day of the till, from the year 2000 until today'),
});

const NO_DAY = {
  not_found: { status: 404, error: 'not_found' },
  future: { status: 400, error: 'invalid_request' },
} as const satisfies Readonly<Record<Extract<DayAnswer<never>, string>, object>>;

/** What yesterday was like, and everything that its figures are made of. */
export const morningRoute: FastifyPluginAsyncZod<MorningRouteOptions> = async (app, { readMorning, readVenueDay, readDishSales, readExchangeReport }) => {
  addQuestion(app, {
    url: '/api/morning',
    summary: 'Revenue, food cost and overspend of yesterday, for every venue of the person, for their cities and sets of brands and for all of them together, with 28 days to compare',
    access: SEES_COSTS,
    answer: morningSchema,
    read: async (request) => {
      // Before the shifts: they may be newer than the report says, but not older.
      const report = readExchangeReport();
      const { lastSuccessAt, ...morning } = await readMorning(scopeOf(request));
      return { ...morning, exchange: describeExchange(report, lastSuccessAt) };
    },
  });
  app.get(
    '/api/venues/:id/days/:day',
    {
      config: { access: SEES_COSTS },
      schema: {
        summary: 'One day of a venue: its shifts, the dishes that were sold, what they have taken and what had brought that',
        params: dayParams,
        response: { 200: venueDaySchema, ...READING_ERRORS },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'no-store');
      try {
        const answer = await readVenueDay(request.params.id, request.params.day, viewOf(request));
        if (typeof answer !== 'string') return answer;
        const { status, error } = NO_DAY[answer];
        return await reply.code(status).send({ error });
      } catch (error) {
        return answerDatabaseFailure(request, reply, error);
      }
    },
  );
  app.get(
    '/api/venues/:id/days/:day/sales',
    {
      config: { access: SEES_COSTS },
      schema: {
        summary: 'The sales that make up one row of the dishes of that day',
        params: dayParams,
        querystring: z.object({
          dishCode: z.string().optional().describe('Left out: the till has told none'),
          dishName: z.string().optional().describe('Left out: the till has told none'),
        }),
        response: { 200: dishSalesSchema, ...READING_ERRORS },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'no-store');
      const { dishCode = null, dishName = null } = request.query;
      try {
        const answer = await readDishSales(request.params.id, request.params.day, { dishCode, dishName }, scopeOf(request));
        if (typeof answer !== 'string') return answer;
        const { status, error } = NO_DAY[answer];
        return await reply.code(status).send({ error });
      } catch (error) {
        return answerDatabaseFailure(request, reply, error);
      }
    },
  );
};
