import { isDeepStrictEqual } from 'node:util';

import { isSameName } from '@rms/domain';

import type { AuditedAddition, AuditedChange, StructureAddition, StructureKind } from '../database/schema.ts';
import { refuse, type Refused } from '../stock/document-store.ts';

interface Named {
  readonly id: string;
  readonly name: string;
}

/** Everything that the structure consists of, as it is right now. */
export interface Structure {
  readonly cities: readonly Named[];
  readonly brands: readonly (Named & { readonly umbrellaBrandId: string | null })[];
  readonly legalEntities: readonly Named[];
  readonly venues: readonly (Named & { readonly cityId: string; readonly address: string })[];
  readonly warehouses: readonly (Named & { readonly venueId: string | null; readonly legalEntityId: string })[];
}

/** What can be corrected. Every kind has some of them. */
export interface CorrectedValues {
  readonly name: string;
  readonly address?: string;
  readonly cityId?: string;
  readonly umbrellaBrandId?: string | null;
}

export interface StructureCorrection {
  readonly kind: StructureKind;
  readonly id: string;
  readonly wanted: CorrectedValues;
  /** With the same fields as `wanted`. */
  readonly seen: CorrectedValues;
}

export const TAKEN_FIELDS = ['name', 'warehouse.name'] as const;
export type TakenField = (typeof TAKEN_FIELDS)[number];

export type StructureRefusal =
  | Refused<'not_found' | 'recorded_differently' | 'umbrella_has_umbrella' | 'changed_meanwhile'>
  | (Refused<'name_taken'> & { readonly field: TakenField });

const LISTS = { city: 'cities', brand: 'brands', legal_entity: 'legalEntities', venue: 'venues', warehouse: 'warehouses' } as const satisfies Record<StructureKind, keyof Structure>;

function nameTaken(field: TakenField): StructureRefusal {
  return { state: 'refused', reason: 'name_taken', field };
}

function isTaken(rows: readonly Named[], name: string): boolean {
  return rows.some((row) => isSameName(row.name, name));
}

function nameOf(rows: readonly Named[], id: string): string | undefined {
  return rows.find((row) => row.id === id)?.name;
}

/** An umbrella brand has none itself. */
function canBeUmbrella({ brands }: Structure, id: string): boolean {
  return brands.some((brand) => brand.id === id && brand.umbrellaBrandId === null);
}

/** Whether something has one of the ids already. */
export function isKnown(structure: Structure, addition: StructureAddition): boolean {
  const isIn = (rows: readonly Named[], id: string) => rows.some((row) => row.id === id);
  return isIn(structure[LISTS[addition.kind]], addition.id) || (addition.kind === 'venue' && isIn(structure.warehouses, addition.warehouse.id));
}

/** Whether it is the same thing sent again. The order of the brands says nothing. */
export function isSameAddition(one: StructureAddition, other: StructureAddition): boolean {
  const inOrder = (addition: StructureAddition) => (addition.kind === 'venue' ? { ...addition, brandIds: addition.brandIds.toSorted() } : addition);
  return isDeepStrictEqual(inOrder(one), inOrder(other));
}

type AdditionDetails = Omit<AuditedAddition, 'kind' | 'name' | 'sent' | 'lines'>;

/** Names of everything that the addition refers to, or why it cannot be. */
function describeAddition(structure: Structure, addition: StructureAddition): AdditionDetails | StructureRefusal {
  switch (addition.kind) {
    case 'city':
    case 'legal_entity':
      return {};
    case 'brand': {
      const { umbrellaBrandId } = addition;
      if (umbrellaBrandId === null) return { umbrellaBrandName: null };
      const umbrellaBrandName = nameOf(structure.brands, umbrellaBrandId);
      return umbrellaBrandName === undefined ? refuse('not_found') : { umbrellaBrandName };
    }
    case 'venue': {
      const { cityId, address, brandIds, warehouse } = addition;
      const cityName = nameOf(structure.cities, cityId);
      const brandNames = brandIds.map((id) => nameOf(structure.brands, id)).filter((name) => name !== undefined);
      const hasOwner = nameOf(structure.legalEntities, warehouse.legalEntityId) !== undefined;
      if (cityName === undefined || brandNames.length < brandIds.length || !hasOwner) return refuse('not_found');
      return { cityName, address, brandNames, warehouseName: warehouse.name };
    }
    case 'warehouse': {
      const venueName = addition.venueId === null ? null : nameOf(structure.venues, addition.venueId);
      const legalEntityName = nameOf(structure.legalEntities, addition.legalEntityId);
      return venueName === undefined || legalEntityName === undefined ? refuse('not_found') : { venueName, legalEntityName };
    }
  }
}

export type PlannedAddition = { readonly state: 'planned'; readonly content: AuditedAddition } | StructureRefusal;

/** What the audit log says about something new, or why it is not added. For ids that nothing has yet. */
export function planAddition(structure: Structure, addition: StructureAddition): PlannedAddition {
  const details = describeAddition(structure, addition);
  if ('state' in details) return details;
  if (isTaken(structure[LISTS[addition.kind]], addition.name)) return nameTaken('name');
  if (addition.kind === 'venue' && isTaken(structure.warehouses, addition.warehouse.name)) return nameTaken('warehouse.name');
  if (addition.kind === 'brand' && addition.umbrellaBrandId !== null && !canBeUmbrella(structure, addition.umbrellaBrandId)) return refuse('umbrella_has_umbrella');
  return { state: 'planned', content: { kind: addition.kind, name: addition.name, ...details, sent: addition, lines: [] } };
}

export type PlannedCorrection = { readonly state: 'planned'; readonly content: AuditedChange } | { readonly state: 'unchanged' } | StructureRefusal;

/** What a correction changes, or why it is not made. */
export function planCorrection(structure: Structure, { kind, id, wanted, seen }: StructureCorrection): PlannedCorrection {
  const rows: readonly (Named & Partial<CorrectedValues>)[] = structure[LISTS[kind]];
  const now = rows.find((row) => row.id === id);
  if (!now) return refuse('not_found');
  const fields = (['name', 'address', 'cityId', 'umbrellaBrandId'] as const).filter((field) => wanted[field] !== undefined);
  if (fields.every((field) => now[field] === wanted[field])) return { state: 'unchanged' };
  if (fields.some((field) => now[field] !== seen[field])) return refuse('changed_meanwhile');

  const changes: AuditedChange['changes'][number][] = [];
  if (now.name !== wanted.name) changes.push({ field: 'name', from: now.name, to: wanted.name });
  if (wanted.address !== undefined && now.address !== wanted.address) changes.push({ field: 'address', from: now.address ?? null, to: wanted.address });
  if (wanted.cityId !== undefined && now.cityId !== wanted.cityId) {
    const to = nameOf(structure.cities, wanted.cityId);
    if (to === undefined) return refuse('not_found');
    changes.push({ field: 'city', from: nameOf(structure.cities, now.cityId ?? '') ?? null, to });
  }
  const { umbrellaBrandId } = wanted;
  const isUmbrellaNew = umbrellaBrandId !== undefined && now.umbrellaBrandId !== umbrellaBrandId;
  if (isUmbrellaNew) {
    const to = umbrellaBrandId === null ? null : nameOf(structure.brands, umbrellaBrandId);
    if (to === undefined) return refuse('not_found');
    changes.push({ field: 'umbrellaBrand', from: nameOf(structure.brands, now.umbrellaBrandId ?? '') ?? null, to });
  }
  // Two venues of one name from earlier may stay as they are, so only a new name is compared.
  const others = rows.filter((row) => row !== now);
  if (!isSameName(now.name, wanted.name) && isTaken(others, wanted.name)) return nameTaken('name');
  if (isUmbrellaNew && umbrellaBrandId !== null) {
    const hasMembers = structure.brands.some((brand) => brand.umbrellaBrandId === id);
    if (hasMembers || umbrellaBrandId === id || !canBeUmbrella(structure, umbrellaBrandId)) return refuse('umbrella_has_umbrella');
  }
  return { state: 'planned', content: { kind, structureId: id, name: now.name, changes, lines: [] } };
}
