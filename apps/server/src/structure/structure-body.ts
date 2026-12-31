import { findTextProblem, LONGEST_ADDRESS, LONGEST_NAME, tidyText } from '@rms/domain';
import { z } from 'zod';

import type { StructureAddition } from '../database/schema.ts';
import { idSchema } from '../stock/document-body.ts';
import type { StructureCorrection } from './structure-rules.ts';

const MOST_BRANDS = 10;

function textSchema(longest: number) {
  return z
    .string()
    .refine((text) => findTextProblem(text, longest) === undefined)
    .transform(tidyText)
    .describe(`1 to ${longest} characters without control characters. Spaces around it are cut off, several in a row become one`);
}
const nameSchema = textSchema(LONGEST_NAME);
const addressSchema = textSchema(LONGEST_ADDRESS);
const newIdSchema = idSchema.describe('Made by the page. The same thing sent again has the same id');
const umbrellaSchema = idSchema.nullable().describe('Null: it belongs to no other brand');

const namedSchema = z.object({ id: newIdSchema, name: nameSchema }).meta({ id: 'NewNamedPart' });
const brandSchema = z.object({ id: newIdSchema, name: nameSchema, umbrellaBrandId: umbrellaSchema }).meta({ id: 'NewBrand' });
const venueSchema = z
  .object({
    id: newIdSchema,
    name: nameSchema,
    cityId: idSchema,
    address: addressSchema,
    brandIds: z
      .array(idSchema)
      .min(1)
      .max(MOST_BRANDS)
      .refine((ids) => new Set(ids).size === ids.length, { error: 'A brand can be named only once' })
      .describe('They work there from today on'),
    warehouse: z.object({ id: newIdSchema, name: nameSchema, legalEntityId: idSchema }),
  })
  .meta({ id: 'NewVenue' });
const warehouseSchema = z
  .object({ id: newIdSchema, name: nameSchema, venueId: idSchema.nullable().describe('Null: a warehouse of the whole group'), legalEntityId: idSchema })
  .meta({ id: 'NewWarehouse' });

type AdditionSchema = z.ZodType<StructureAddition>;

export const newCitySchema: AdditionSchema = namedSchema.transform((body) => ({ kind: 'city' as const, ...body }));
export const newLegalEntitySchema: AdditionSchema = namedSchema.transform((body) => ({ kind: 'legal_entity' as const, ...body }));
export const newBrandSchema: AdditionSchema = brandSchema.transform((body) => ({ kind: 'brand' as const, ...body }));
export const newVenueSchema: AdditionSchema = venueSchema.transform((body) => ({ kind: 'venue' as const, ...body }));
export const newWarehouseSchema: AdditionSchema = warehouseSchema.transform((body) => ({ kind: 'warehouse' as const, ...body }));

/** What a correction says besides the thing that it is about. */
export type CorrectionBody = Pick<StructureCorrection, 'wanted' | 'seen'>;
type CorrectionSchema = z.ZodType<CorrectionBody>;

/** Exactly as the server has told it: names from before the rules of today are not changed on the way. */
const seenTextSchema = z.string();
const SEEN = 'What the person has seen before they have typed';

export const correctedNameSchema: CorrectionSchema = z
  .object({ name: nameSchema, seen: z.object({ name: seenTextSchema }).describe(SEEN) })
  .meta({ id: 'CorrectedName' })
  .transform(({ seen, ...wanted }) => ({ wanted, seen }));
export const correctedBrandSchema: CorrectionSchema = z
  .object({ name: nameSchema, umbrellaBrandId: umbrellaSchema, seen: z.object({ name: seenTextSchema, umbrellaBrandId: umbrellaSchema }).describe(SEEN) })
  .meta({ id: 'CorrectedBrand' })
  .transform(({ seen, ...wanted }) => ({ wanted, seen }));
export const correctedVenueSchema: CorrectionSchema = z
  .object({
    name: nameSchema,
    address: addressSchema,
    cityId: idSchema,
    seen: z.object({ name: seenTextSchema, address: seenTextSchema, cityId: idSchema }).describe(SEEN),
  })
  .meta({ id: 'CorrectedVenue' })
  .transform(({ seen, ...wanted }) => ({ wanted, seen }));
