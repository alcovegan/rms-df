import type { Structure } from '../ask-structure.ts';

/** A small group with one legal entity. */
export const STRUCTURE: Structure = {
  cities: [{ id: 'lake', name: 'Приозёрск' }],
  brands: [
    { id: 'basket', name: 'Лукошко', umbrellaBrandId: null },
    { id: 'pizza', name: 'Лукошко Пицца', umbrellaBrandId: 'basket' },
  ],
  legalEntities: [{ id: 'company', name: 'ООО «Лукошко»' }],
  venues: [{ id: 'river', name: 'Пицца на Речной', cityId: 'lake', address: 'ул. Речная, 1', brandIds: ['pizza'] }],
  warehouses: [{ id: 'store', name: 'Склад пиццы', venueId: 'river', legalEntityId: 'company' }],
};
export const TWO_OWNERS: Structure = { ...STRUCTURE, legalEntities: [...STRUCTURE.legalEntities, { id: 'person', name: 'ИП Рябинин' }] };
