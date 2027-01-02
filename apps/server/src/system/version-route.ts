import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { Version } from '../settings.ts';

/** Either both or none: in development there is no version. */
const systemVersionSchema = z
  .object({ version: z.string().nullable(), versionTime: z.iso.datetime().nullable() })
  .meta({ id: 'SystemVersion' });

export interface VersionRouteOptions {
  readonly version?: Version | undefined;
}

/** Does not ask the database: while that is away, the version is what a person wants to know. */
export const versionRoute: FastifyPluginAsyncZod<VersionRouteOptions> = async (app, { version }) => {
  app.get(
    '/api/system/version',
    {
      config: { access: { section: 'system', level: 'sees', place: 'none' }, isOpen: true },
      schema: { summary: 'Which version of RMS works here', response: { 200: systemVersionSchema } },
    },
    (_request, reply) => {
      reply.header('cache-control', 'no-store');
      return { version: version?.number ?? null, versionTime: version?.time ?? null };
    },
  );
};
