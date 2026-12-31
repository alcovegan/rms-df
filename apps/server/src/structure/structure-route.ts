import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { answerDatabaseFailure, RECORDING_ERRORS } from '../api-errors.ts';
import type { StructureKind } from '../database/schema.ts';
import { addQuestion } from '../question-route.ts';
import { CREATED, REFUSALS, REPEATED } from '../refusals.ts';
import { idSchema } from '../stock/document-body.ts';
import { type FindUser, requireUser, userOf } from '../users/identify-user.ts';
import {
  correctedBrandSchema,
  correctedNameSchema,
  correctedVenueSchema,
  newBrandSchema,
  newCitySchema,
  newLegalEntitySchema,
  newVenueSchema,
  newWarehouseSchema,
} from './structure-body.ts';
import type { ReadStructure } from './structure-reader.ts';
import { structureConflictSchema, structureRecordedSchema, structureSchema } from './structure-schemas.ts';
import type { StructureEditor, StructureOutcome } from './structure-store.ts';

export interface StructureRouteOptions {
  readonly readStructure: ReadStructure;
}

export const structureRoute: FastifyPluginAsyncZod<StructureRouteOptions> = async (app, { readStructure }) => {
  addQuestion(app, {
    url: '/api/structure',
    summary: 'Cities, brands, legal entities, venues and warehouses of the group',
    access: { section: 'group_structure', level: 'sees' },
    answer: structureSchema,
    read: readStructure,
  });
};

export interface StructureRecordingOptions extends StructureEditor {
  readonly findUser: FindUser;
}

const DECIDES = { access: { section: 'group_structure', level: 'decides' } } as const;
const ERRORS = { ...RECORDING_ERRORS, 409: structureConflictSchema } as const;

const PARTS = [
  { url: '/api/cities', kind: 'city', what: 'a city', added: newCitySchema, corrected: correctedNameSchema },
  { url: '/api/brands', kind: 'brand', what: 'a brand', added: newBrandSchema, corrected: correctedBrandSchema },
  { url: '/api/legal-entities', kind: 'legal_entity', what: 'a legal entity', added: newLegalEntitySchema, corrected: correctedNameSchema },
  { url: '/api/venues', kind: 'venue', what: 'a venue', added: newVenueSchema, corrected: correctedVenueSchema },
  { url: '/api/warehouses', kind: 'warehouse', what: 'a warehouse', added: newWarehouseSchema, corrected: correctedNameSchema },
] as const satisfies readonly { readonly kind: StructureKind; readonly [more: string]: unknown }[];

async function answerRecording(request: FastifyRequest, reply: FastifyReply, id: string, created: number, record: () => Promise<StructureOutcome>) {
  try {
    const outcome = await record();
    if (outcome.state === 'refused') {
      const { status, error } = REFUSALS[outcome.reason];
      return await reply.code(status).send({ error, ...('field' in outcome && { field: outcome.field }) });
    }
    return await reply.code(outcome.state === 'recorded' ? created : REPEATED).send({ id });
  } catch (error) {
    return answerDatabaseFailure(request, reply, error);
  }
}

export const structureRecordingRoute: FastifyPluginAsyncZod<StructureRecordingOptions> = async (app, { findUser, addToStructure, correctStructure }) => {
  requireUser(app, findUser);
  for (const { url, kind, what, added, corrected } of PARTS) {
    app.post(
      url,
      {
        config: DECIDES,
        schema: {
          summary: `Adds ${what}. Safe to repeat with the same id`,
          body: added,
          response: { [CREATED]: structureRecordedSchema, [REPEATED]: structureRecordedSchema, ...ERRORS },
        },
      },
      (request, reply) => answerRecording(request, reply, request.body.id, CREATED, () => addToStructure(request.body, userOf(request).id)),
    );
    app.put(
      `${url}/:id`,
      {
        config: DECIDES,
        schema: {
          summary: `Corrects ${what}. Changes nothing if it already is what is asked for`,
          params: z.object({ id: idSchema }),
          body: corrected,
          response: { [REPEATED]: structureRecordedSchema, ...ERRORS },
        },
      },
      (request, reply) => {
        const { id } = request.params;
        return answerRecording(request, reply, id, REPEATED, () => correctStructure({ kind, id, ...request.body }, userOf(request).id));
      },
    );
  }
};
