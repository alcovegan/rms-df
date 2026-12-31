import type { StructureKind } from '../addresses.ts';
import type { Structure } from './ask-structure.ts';

/** What a form may ask besides the person, in the words of the page. */
export type StructureField = 'name' | 'cityId' | 'address' | 'brandIds' | 'warehouseName' | 'venueId' | 'legalEntityId' | 'umbrellaBrandId';

interface KindOfPart {
  readonly url: string;
  readonly list: keyof Structure;
  /** In the order of the form. */
  readonly added: readonly StructureField[];
  readonly corrected: readonly StructureField[];
}

export const KINDS: Readonly<Record<StructureKind, KindOfPart>> = {
  city: { url: '/api/cities', list: 'cities', added: ['name'], corrected: ['name'] },
  brand: { url: '/api/brands', list: 'brands', added: ['name', 'umbrellaBrandId'], corrected: ['name', 'umbrellaBrandId'] },
  'legal-entity': { url: '/api/legal-entities', list: 'legalEntities', added: ['name'], corrected: ['name'] },
  venue: { url: '/api/venues', list: 'venues', added: ['name', 'cityId', 'address', 'brandIds', 'warehouseName', 'legalEntityId'], corrected: ['name', 'address', 'cityId'] },
  warehouse: { url: '/api/warehouses', list: 'warehouses', added: ['name', 'venueId', 'legalEntityId'], corrected: ['name'] },
};
