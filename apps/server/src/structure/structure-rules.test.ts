import { describe, expect, test } from 'vitest';

import type { StructureAddition } from '../database/schema.ts';
import { isKnown, isSameAddition, planAddition, planCorrection, type Structure, type StructureCorrection } from './structure-rules.ts';

const STRUCTURE: Structure = {
  cities: [{ id: 'lake', name: 'Приозёрск' }, { id: 'hill', name: 'Верхний Яр' }],
  brands: [
    { id: 'basket', name: 'Лукошко', umbrellaBrandId: null },
    { id: 'pizza', name: 'Лукошко Пицца', umbrellaBrandId: 'basket' },
    { id: 'pies', name: 'Пироги', umbrellaBrandId: null },
  ],
  legalEntities: [{ id: 'company', name: 'ООО «Лукошко»' }],
  venues: [
    { id: 'river', name: 'Пицца на Речной', cityId: 'lake', address: 'ул. Речная, 1' },
    // From before the server refused it.
    { id: 'twin', name: 'пицца на  речной', cityId: 'lake', address: 'ул. Речная, 2' },
    { id: 'garden', name: 'Кофейня', cityId: 'lake', address: 'ул. Садовая, 5' },
  ],
  warehouses: [{ id: 'store', name: 'Склад кофейни', venueId: 'garden', legalEntityId: 'company' }],
};
const VENUE = {
  kind: 'venue',
  id: 'new',
  name: 'Кофейня на Мира',
  cityId: 'hill',
  address: 'ул. Мира, 1',
  brandIds: ['pies', 'pizza'],
  warehouse: { id: 'new-store', name: 'Склад Кофейня на Мира', legalEntityId: 'company' },
} as const satisfies StructureAddition;

describe('something new', () => {
  test('is told in names', () => {
    expect(planAddition(STRUCTURE, VENUE)).toMatchObject({
      state: 'planned',
      content: { kind: 'venue', name: 'Кофейня на Мира', cityName: 'Верхний Яр', address: 'ул. Мира, 1', brandNames: ['Пироги', 'Лукошко Пицца'], warehouseName: 'Склад Кофейня на Мира' },
    });
    expect(planAddition(STRUCTURE, { kind: 'warehouse', id: 'new', name: 'Общий', venueId: null, legalEntityId: 'company' })).toMatchObject({
      content: { kind: 'warehouse', name: 'Общий', venueName: null, legalEntityName: 'ООО «Лукошко»' },
    });
    expect(planAddition(STRUCTURE, { kind: 'brand', id: 'new', name: 'Лукошко Суши', umbrellaBrandId: 'basket' })).toMatchObject({ content: { umbrellaBrandName: 'Лукошко' } });
  });

  test.each<[string, StructureAddition]>([
    ['city', { kind: 'city', id: 'new', name: 'ПРИОЗЕРСК' }],
    ['brand', { kind: 'brand', id: 'new', name: 'пироги', umbrellaBrandId: null }],
    ['legal entity', { kind: 'legal_entity', id: 'new', name: 'ооо  «лукошко»' }],
    ['venue', { ...VENUE, name: 'кофейня' }],
    ['warehouse', { kind: 'warehouse', id: 'new', name: 'СКЛАД КОФЕЙНИ', venueId: null, legalEntityId: 'company' }],
  ])('a second %s of one name is refused', (_what, addition) => {
    expect(planAddition(STRUCTURE, addition)).toEqual({ state: 'refused', reason: 'name_taken', field: 'name' });
  });

  test('the name of the warehouse of a new venue is refused apart', () => {
    expect(planAddition(STRUCTURE, { ...VENUE, warehouse: { ...VENUE.warehouse, name: 'склад кофейни' } })).toEqual({ state: 'refused', reason: 'name_taken', field: 'warehouse.name' });
  });

  test('a brand may be called like a city', () => {
    expect(planAddition(STRUCTURE, { kind: 'brand', id: 'new', name: 'Приозёрск', umbrellaBrandId: null }).state).toBe('planned');
  });

  test.each<[string, StructureAddition]>([
    ['city', { ...VENUE, cityId: 'nowhere' }],
    ['brand', { ...VENUE, brandIds: ['pies', 'unknown'] }],
    ['legal entity', { ...VENUE, warehouse: { ...VENUE.warehouse, legalEntityId: 'nobody' } }],
    ['venue', { kind: 'warehouse', id: 'new', name: 'Бар', venueId: 'nowhere', legalEntityId: 'company' }],
    ['umbrella brand', { kind: 'brand', id: 'new', name: 'Суши', umbrellaBrandId: 'unknown' }],
  ])('an unknown %s is not found', (_what, addition) => {
    expect(planAddition(STRUCTURE, addition)).toEqual({ state: 'refused', reason: 'not_found' });
  });

  test('a member of an umbrella brand cannot be an umbrella', () => {
    expect(planAddition(STRUCTURE, { kind: 'brand', id: 'new', name: 'Суши', umbrellaBrandId: 'pizza' })).toEqual({ state: 'refused', reason: 'umbrella_has_umbrella' });
  });

  test('its id is known if either the venue or its warehouse is there', () => {
    expect(isKnown(STRUCTURE, VENUE)).toBe(false);
    expect(isKnown(STRUCTURE, { ...VENUE, id: 'river' })).toBe(true);
    expect(isKnown(STRUCTURE, { ...VENUE, warehouse: { ...VENUE.warehouse, id: 'store' } })).toBe(true);
  });

  test('sent again it is the same one, in whatever order the brands come', () => {
    expect(isSameAddition(VENUE, { ...VENUE, brandIds: ['pizza', 'pies'] })).toBe(true);
    expect(isSameAddition(VENUE, { ...VENUE, brandIds: ['pizza'] })).toBe(false);
    expect(isSameAddition(VENUE, { ...VENUE, warehouse: { ...VENUE.warehouse, name: 'Другой' } })).toBe(false);
  });
});

describe('a correction', () => {
  const SEEN = { name: 'Кофейня', address: 'ул. Садовая, 5', cityId: 'lake' };
  const ofGarden = (changes: object, seen: object = {}): StructureCorrection => ({ kind: 'venue', id: 'garden', wanted: { ...SEEN, ...changes }, seen: { ...SEEN, ...seen } });

  test('tells only what is different, in names', () => {
    expect(planCorrection(STRUCTURE, ofGarden({ name: 'Кофейня у пруда', cityId: 'hill' }))).toMatchObject({
      state: 'planned',
      content: { kind: 'venue', name: 'Кофейня', changes: [{ field: 'name', from: 'Кофейня', to: 'Кофейня у пруда' }, { field: 'city', from: 'Приозёрск', to: 'Верхний Яр' }] },
    });
  });

  test('that is there already changes nothing, whatever was seen', () => {
    expect(planCorrection(STRUCTURE, ofGarden({}, { name: 'Прежнее' }))).toEqual({ state: 'unchanged' });
  });

  test.each([{ name: 'Прежнее' }, { address: 'ул. Садовая, 4' }, { cityId: 'hill' }])('of something that was not seen as it is now is refused: %j', (seen) => {
    expect(planCorrection(STRUCTURE, ofGarden({ name: 'Кофейня у пруда' }, seen))).toEqual({ state: 'refused', reason: 'changed_meanwhile' });
  });

  test('may write the same name in another way, but not take that of another venue', () => {
    expect(planCorrection(STRUCTURE, ofGarden({ name: 'КОФЕЙНЯ' })).state).toBe('planned');
    expect(planCorrection(STRUCTURE, ofGarden({ name: 'ПИЦЦА на Речной' }))).toEqual({ state: 'refused', reason: 'name_taken', field: 'name' });
  });

  test('of the address is possible while two venues of one name are left from earlier', () => {
    const seen = { name: 'Пицца на Речной', address: 'ул. Речная, 1', cityId: 'lake' };
    expect(planCorrection(STRUCTURE, { kind: 'venue', id: 'river', wanted: { ...seen, address: 'ул. Речная, 3' }, seen }).state).toBe('planned');
  });

  test('of something unknown or to an unknown city is not found', () => {
    expect(planCorrection(STRUCTURE, { ...ofGarden({ name: 'Новое' }), id: 'nowhere' })).toEqual({ state: 'refused', reason: 'not_found' });
    expect(planCorrection(STRUCTURE, ofGarden({ cityId: 'nowhere' }))).toEqual({ state: 'refused', reason: 'not_found' });
  });

  const ofBrand = (id: string, umbrellaBrandId: string | null): StructureCorrection => {
    const brand = STRUCTURE.brands.find((one) => one.id === id);
    if (!brand) throw new Error(`No brand ${id}`);
    const seen = { name: brand.name, umbrellaBrandId: brand.umbrellaBrandId };
    return { kind: 'brand', id, wanted: { ...seen, umbrellaBrandId }, seen };
  };

  test('takes a brand out of its umbrella or puts it under one', () => {
    expect(planCorrection(STRUCTURE, ofBrand('pizza', null))).toMatchObject({ content: { changes: [{ field: 'umbrellaBrand', from: 'Лукошко', to: null }] } });
    expect(planCorrection(STRUCTURE, ofBrand('pies', 'basket'))).toMatchObject({ content: { changes: [{ field: 'umbrellaBrand', from: null, to: 'Лукошко' }] } });
  });

  test.each([
    ['a brand with members', 'basket', 'pies'],
    ['under a member', 'pies', 'pizza'],
    ['under itself', 'pies', 'pies'],
  ])('that puts %s under an umbrella is refused', (_what, id, umbrella) => {
    expect(planCorrection(STRUCTURE, ofBrand(id, umbrella))).toEqual({ state: 'refused', reason: 'umbrella_has_umbrella' });
  });
});
