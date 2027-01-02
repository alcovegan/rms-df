import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';

import { addQuestion } from '../question-route.ts';
import type { StatusRouteOptions } from './status-route.ts';

const clockSchema = z.object({ now: z.iso.datetime() }).meta({ id: 'Clock' });

/** Phones have clocks of their own, and those may be wrong by hours. Documents are compared with the one of the database. */
export const clockRoute: FastifyPluginAsync<StatusRouteOptions> = async (app, { readDatabaseTime }) => {
  addQuestion(app, {
    url: '/api/clock',
    summary: 'The time by which RMS records documents',
    access: { section: 'system', level: 'sees', place: 'none' },
    answer: clockSchema,
    read: async () => ({ now: await readDatabaseTime() }),
  });
};
