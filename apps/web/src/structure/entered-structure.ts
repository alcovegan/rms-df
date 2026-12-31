import { findTextProblem, isSameName, LONGEST_ADDRESS, LONGEST_NAME, type TextProblem, tidyText } from '@rms/domain';
import { z } from 'zod';

import type { StructureKind } from '../addresses.ts';
import type { Structure } from './ask-structure.ts';
import { KINDS, type StructureField } from './kinds.ts';
import { suggestWarehouseName } from './texts.ts';

/** Choices that are no brand and no venue. */
export const NO_UMBRELLA = 'none';
export const WHOLE_GROUP = 'group';
/** More of them in one venue the server refuses. */
const MOST_BRANDS = 10;

/** Of all kinds together, right or wrong. A form shows and sends only its own. */
const valuesSchema = z.object({
  name: z.string(),
  cityId: z.string(),
  address: z.string(),
  brandIds: z.array(z.string()),
  /** Null while nobody has typed there: then it follows the name of the venue. */
  warehouseName: z.string().nullable(),
  venueId: z.string(),
  legalEntityId: z.string(),
  umbrellaBrandId: z.string(),
});
export type StructureValues = z.infer<typeof valuesSchema>;

const EMPTY: StructureValues = { name: '', cityId: '', address: '', brandIds: [], warehouseName: null, venueId: '', legalEntityId: '', umbrellaBrandId: NO_UMBRELLA };

/** What can be corrected, exactly as the server has told it. */
const seenSchema = z.object({ name: z.string(), address: z.string().optional(), cityId: z.string().optional(), umbrellaBrandId: z.string().nullable().optional() });
export type SeenPart = z.infer<typeof seenSchema>;

export const enteredStructureSchema = z.object({
  userId: z.string(),
  /** Null while nobody has typed anything. */
  values: valuesSchema.nullable(),
  /** Only of a correction: what stood there when somebody began to type. */
  seen: seenSchema.nullable(),
});
export type EnteredStructure = z.infer<typeof enteredStructureSchema>;

export const structureBodySchema = z.object({
  /** Not in a correction. */
  id: z.string().optional(),
  name: z.string(),
  cityId: z.string().optional(),
  address: z.string().optional(),
  brandIds: z.array(z.string()).optional(),
  warehouse: z.object({ id: z.string(), name: z.string(), legalEntityId: z.string() }).optional(),
  venueId: z.string().nullable().optional(),
  legalEntityId: z.string().optional(),
  umbrellaBrandId: z.string().nullable().optional(),
  seen: seenSchema.optional(),
});
export type StructureBody = z.infer<typeof structureBodySchema>;

/** The thing itself as it is now. Undefined if there is none with this id. */
export function findPart(structure: Structure, kind: StructureKind, id: string): SeenPart | undefined {
  const rows: readonly (SeenPart & { readonly id: string })[] = structure[KINDS[kind].list];
  const part = rows.find((row) => row.id === id);
  if (!part) return undefined;
  const { name, address, cityId, umbrellaBrandId } = part;
  return { name, ...(address !== undefined && { address }), ...(cityId !== undefined && { cityId }), ...(umbrellaBrandId !== undefined && { umbrellaBrandId }) };
}

/** What stands in the fields. `part`: what is corrected, and until somebody types it is shown as it is now. */
export function shownValues({ values }: Pick<EnteredStructure, 'values'>, part: SeenPart | undefined): StructureValues {
  if (values) return values;
  return part ? { ...EMPTY, name: part.name, address: part.address ?? '', cityId: part.cityId ?? '', umbrellaBrandId: part.umbrellaBrandId ?? NO_UMBRELLA } : EMPTY;
}

export function warehouseNameOf({ name, warehouseName }: StructureValues): string {
  return warehouseName ?? suggestWarehouseName(name);
}

/** Nobody is asked about the only one. */
function ownerOf({ legalEntityId }: StructureValues, { legalEntities }: Structure): string {
  const [only, ...others] = legalEntities;
  return only && others.length === 0 ? only.id : legalEntityId;
}

/** A brand that others belong to can belong to none. */
export function hasMembers({ brands }: Structure, id: string | undefined): boolean {
  return id !== undefined && brands.some(({ umbrellaBrandId }) => umbrellaBrandId === id);
}

/** The fields that a person has to see. `id`: of the thing that is corrected. */
export function shownFields(kind: StructureKind, id: string | undefined, structure: Structure): readonly StructureField[] {
  const isShown = (field: StructureField): boolean => {
    if (field === 'legalEntityId') return structure.legalEntities.length !== 1;
    return field !== 'umbrellaBrandId' || !hasMembers(structure, id);
  };
  return KINDS[kind][id === undefined ? 'added' : 'corrected'].filter(isShown);
}

export type StructureMistakes = Partial<Record<StructureField, TextProblem>>;

/** Everything that keeps the form from being sent, besides the person. */
export function findStructureMistakes(fields: readonly StructureField[], values: StructureValues, structure: Structure): StructureMistakes {
  const { cities, venues, legalEntities } = structure;
  const chosen = (rows: readonly { readonly id: string }[], id: string) => (rows.some((row) => row.id === id) ? undefined : 'missing');
  const find: Readonly<Record<StructureField, () => TextProblem | undefined>> = {
    name: () => findTextProblem(tidyText(values.name), LONGEST_NAME),
    address: () => findTextProblem(tidyText(values.address), LONGEST_ADDRESS),
    warehouseName: () => findTextProblem(tidyText(warehouseNameOf(values)), LONGEST_NAME),
    cityId: () => chosen(cities, values.cityId),
    venueId: () => (values.venueId === WHOLE_GROUP ? undefined : chosen(venues, values.venueId)),
    legalEntityId: () => chosen(legalEntities, values.legalEntityId),
    brandIds: () => (values.brandIds.length === 0 ? 'missing' : values.brandIds.length > MOST_BRANDS ? 'too_long' : undefined),
    umbrellaBrandId: () => undefined,
  };
  const mistakes: StructureMistakes = {};
  for (const field of fields) {
    const problem = find[field]();
    if (problem) mistakes[field] = problem;
  }
  return mistakes;
}

/** Only for values without mistakes. */
export function toStructureBody(fields: readonly StructureField[], values: StructureValues, structure: Structure, createId: () => string): StructureBody {
  const has = (field: StructureField): boolean => fields.includes(field);
  const legalEntityId = ownerOf(values, structure);
  return {
    name: tidyText(values.name),
    ...(has('address') && { address: tidyText(values.address) }),
    ...(has('cityId') && { cityId: values.cityId }),
    ...(has('brandIds') && { brandIds: values.brandIds }),
    ...(has('umbrellaBrandId') && { umbrellaBrandId: values.umbrellaBrandId === NO_UMBRELLA ? null : values.umbrellaBrandId }),
    ...(has('venueId') && { venueId: values.venueId === WHOLE_GROUP ? null : values.venueId, legalEntityId }),
    ...(has('warehouseName') && { warehouse: { id: createId(), name: tidyText(warehouseNameOf(values)), legalEntityId } }),
  };
}

/** Whether the correction would change nothing of what the person has seen. */
export function isUnchanged({ values, seen }: EnteredStructure): boolean {
  if (!values || !seen) return true;
  const { umbrellaBrandId } = shownValues({ values: null }, seen);
  return (
    seen.name === tidyText(values.name) &&
    (seen.address === undefined || seen.address === tidyText(values.address)) &&
    (seen.cityId === undefined || seen.cityId === values.cityId) &&
    umbrellaBrandId === values.umbrellaBrandId
  );
}

/** The name that is there already, as it is written there. Undefined until the page has heard of it. */
export function findTakenName(rows: Structure[keyof Structure], name: string, ownId: string | undefined): string | undefined {
  return rows.find((row) => row.id !== ownId && isSameName(row.name, name))?.name;
}
