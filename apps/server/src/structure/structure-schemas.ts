import { z } from 'zod';

import { apiErrorSchema } from '../api-errors.ts';
import { TAKEN_FIELDS } from './structure-rules.ts';

const namedSchema = z.object({ id: z.uuid(), name: z.string() });

export const structureSchema = z
  .object({
    cities: z.array(namedSchema),
    brands: z.array(namedSchema.extend({ umbrellaBrandId: z.uuid().nullable().describe('Null for a brand on its own and for an umbrella brand') })),
    legalEntities: z.array(namedSchema),
    venues: z.array(namedSchema.extend({ cityId: z.uuid(), address: z.string(), brandIds: z.array(z.uuid()).describe('Those that work there today') })),
    warehouses: z.array(namedSchema.extend({ venueId: z.uuid().nullable().describe('Null for a warehouse of the whole group'), legalEntityId: z.uuid() })),
  })
  .meta({ id: 'Structure' });

export type ShownStructure = z.input<typeof structureSchema>;

export const structureRecordedSchema = z.object({ id: z.uuid() }).meta({ id: 'RecordedStructure' });

export const structureConflictSchema = apiErrorSchema.extend({ field: z.enum(TAKEN_FIELDS).optional().describe('Only for name_taken: whose name') }).meta({ id: 'StructureConflict' });
