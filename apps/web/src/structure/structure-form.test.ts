import { describe, expect, test, vi } from 'vitest';

import type { StructureKind } from '../addresses.ts';
import type { SendingOutcome } from '../forms/send.ts';
import type { TextStorage } from '../lib/storage.ts';
import type { Structure } from './ask-structure.ts';
import { findStructureMistakes, findTakenName, isUnchanged, shownFields, shownValues, warehouseNameOf, WHOLE_GROUP } from './entered-structure.ts';
import { createStructureForm, type StructureFormOptions } from './structure-form.ts';
import { STRUCTURE, TWO_OWNERS } from './test-support/structure.ts';

const OLGA = 'olga';
const VENUE = { name: ' Кофейня  на Мира', cityId: 'lake', address: 'ул. Мира, 1', brandIds: ['pizza'] };
const LOST: SendingOutcome<{ id: string }> = { state: 'unknown', trouble: 'server-down' };

function createStorage(): TextStorage {
  const texts = new Map<string, string>();
  return { getItem: (key) => texts.get(key) ?? null, setItem: (key, text) => void texts.set(key, text), removeItem: (key) => void texts.delete(key) };
}

function create(changes: Partial<StructureFormOptions> = {}) {
  let count = 0;
  const send = vi.fn<StructureFormOptions['send']>(async () => ({ state: 'recorded', id: 'answered' }));
  const form = createStructureForm({ kind: 'venue', id: undefined, storage: createStorage(), send, createId: () => `id-${(count += 1)}`, ...changes });
  form.chooseUser(OLGA);
  return { form, send };
}

describe('a new part', () => {
  test('a venue goes together with its warehouse, whose owner is the only one', async () => {
    const { form, send } = create();
    form.choose(VENUE, STRUCTURE);
    await form.send(STRUCTURE);
    expect(send).toHaveBeenCalledExactlyOnceWith({
      userId: OLGA,
      body: { id: 'id-1', ...VENUE, name: 'Кофейня на Мира', warehouse: { id: 'id-2', name: 'Склад Кофейня на Мира', legalEntityId: 'company' } },
    });
  });

  test('without an answer it is repeated as it was, with both ids, also after loading the page again', async () => {
    const storage = createStorage();
    const first = vi.fn<StructureFormOptions['send']>(async () => LOST);
    const { form } = create({ storage, send: first });
    form.choose(VENUE, STRUCTURE);
    await form.send(STRUCTURE);
    form.choose({ name: 'Другое' }, STRUCTURE);
    const { form: again, send } = create({ storage, createId: () => 'another' });
    expect(again.getState().phase.name).toBe('unknown');
    await again.send(STRUCTURE);
    expect(send.mock.calls).toEqual(first.mock.calls);
  });

  test('a warehouse of the whole group has no venue, and with two owners the chosen one is sent', async () => {
    const { form, send } = create({ kind: 'warehouse' });
    form.choose({ name: 'Общий', venueId: WHOLE_GROUP, legalEntityId: 'person' }, TWO_OWNERS);
    await form.send(TWO_OWNERS);
    expect(send.mock.lastCall?.[0].body).toEqual({ id: 'id-1', name: 'Общий', venueId: null, legalEntityId: 'person' });
  });

  test('a brand on its own has no umbrella', async () => {
    const { form, send } = create({ kind: 'brand' });
    form.choose({ name: 'Пироги' }, STRUCTURE);
    await form.send(STRUCTURE);
    expect(send.mock.lastCall?.[0].body).toEqual({ id: 'id-1', name: 'Пироги', umbrellaBrandId: null });
  });

  test('every kind has a draft of its own', () => {
    const storage = createStorage();
    create({ storage }).form.choose({ name: 'Кофейня' }, STRUCTURE);
    expect(create({ storage, kind: 'city' }).form.getState().entered.typed).toEqual({});
    expect(create({ storage }).form.getState().entered.typed.name).toBe('Кофейня');
  });

  test('a refusal says at which field a name is taken', async () => {
    const { form } = create({ send: async () => ({ state: 'refused', refusal: 'name_taken', field: 'warehouse.name' }) });
    form.choose(VENUE, STRUCTURE);
    await form.send(STRUCTURE);
    expect(form.getState().phase).toMatchObject({ name: 'editing', refusal: 'name_taken', field: 'warehouse.name' });
  });
});

describe('the name of the warehouse', () => {
  const nameAfter = (...changes: Parameters<ReturnType<typeof create>['form']['choose']>[0][]) => {
    const { form } = create();
    for (const change of changes) form.choose(change, STRUCTURE);
    return warehouseNameOf(shownValues(form.getState().entered.typed, undefined));
  };

  test('follows the venue until somebody types there', () => {
    expect(nameAfter({ name: 'Кофейня' }, { name: 'Кофейня на Мира' })).toBe('Склад Кофейня на Мира');
    expect(nameAfter({ name: 'Кофейня' }, { warehouseName: 'Кухня' }, { name: 'Кофейня на Мира' })).toBe('Кухня');
    expect(nameAfter({ name: 'Кофейня' }, { warehouseName: '' })).toBe('');
  });

  test('is empty as long as the venue has none', () => {
    expect(nameAfter({ name: ' ' })).toBe('');
  });
});

describe('a correction', () => {
  const RIVER = { name: 'Пицца на Речной', address: 'ул. Речная, 1', cityId: 'lake' };
  const renamed = (name: string): Structure => ({ ...STRUCTURE, venues: STRUCTURE.venues.map((venue) => ({ ...venue, name })) });

  test('sends the fields as they stand there and what has been seen before the typing, whatever has come since', async () => {
    const { form, send } = create({ id: 'river' });
    form.choose({ address: 'ул. Речная, 2' }, STRUCTURE);
    form.choose({ address: 'ул. Речная, 3' }, renamed('Пицца'));
    await form.send(renamed('Пицца'));
    expect(send.mock.lastCall?.[0].body).toEqual({ ...RIVER, name: 'Пицца', address: 'ул. Речная, 3', seen: RIVER });
  });

  test('after somebody else was faster, the typed text stays and the next one is sent with what is there now', async () => {
    const answers: SendingOutcome<{ id: string }>[] = [{ state: 'refused', refusal: 'changed_meanwhile' }, { state: 'recorded', id: 'river' }];
    const send = vi.fn<StructureFormOptions['send']>(async () => answers.shift() ?? LOST);
    const { form } = create({ id: 'river', send });
    form.choose({ name: 'Пиццерия' }, STRUCTURE);
    await form.send(STRUCTURE);
    form.takeAsSeen(STRUCTURE);
    form.takeAsSeen(renamed('Пицца'));
    expect(form.getState()).toMatchObject({ phase: { name: 'editing', refusal: 'changed_meanwhile' }, entered: { typed: { name: 'Пиццерия' } } });
    await form.send(renamed('Пицца'));
    expect(send.mock.lastCall?.[0].body).toEqual({ ...RIVER, name: 'Пиццерия', seen: { ...RIVER, name: 'Пицца' } });
  });

  test('does not take back what somebody else has corrected in another field', async () => {
    const moved: Structure = { ...STRUCTURE, venues: STRUCTURE.venues.map((venue) => ({ ...venue, address: 'ул. Речная, 9' })) };
    const answers: SendingOutcome<{ id: string }>[] = [{ state: 'refused', refusal: 'changed_meanwhile' }, { state: 'recorded', id: 'river' }];
    const send = vi.fn<StructureFormOptions['send']>(async () => answers.shift() ?? LOST);
    const { form } = create({ id: 'river', send });
    form.choose({ name: 'Пиццерия' }, STRUCTURE);
    await form.send(STRUCTURE);
    form.takeAsSeen(moved);
    await form.send(moved);
    expect(send.mock.lastCall?.[0].body).toEqual({ ...RIVER, name: 'Пиццерия', address: 'ул. Речная, 9', seen: { ...RIVER, address: 'ул. Речная, 9' } });
  });

  test('shows the thing as it is now until somebody types', () => {
    const { form } = create({ id: 'river' });
    expect(shownValues(form.getState().entered.typed, { name: 'Пицца', address: 'ул. Речная, 1', cityId: 'lake' })).toMatchObject({ name: 'Пицца', address: 'ул. Речная, 1', cityId: 'lake' });
  });

  test('that changes nothing is known as such', () => {
    const { form } = create({ id: 'river' });
    expect(isUnchanged(form.getState().entered)).toBe(true);
    form.choose({ name: 'Пицца  на Речной ' }, STRUCTURE);
    expect(isUnchanged(form.getState().entered)).toBe(true);
    form.choose({ name: 'ПИЦЦА на Речной' }, STRUCTURE);
    expect(isUnchanged(form.getState().entered)).toBe(false);
  });
});

describe('the fields', () => {
  test('the owner of a warehouse is asked for only if there are several', () => {
    expect([shownFields('venue', undefined, STRUCTURE).includes('legalEntityId'), shownFields('venue', undefined, TWO_OWNERS).includes('legalEntityId')]).toEqual([false, true]);
  });

  test('a brand that others belong to is not asked for its own umbrella', () => {
    expect([shownFields('brand', 'basket', STRUCTURE), shownFields('brand', 'pizza', STRUCTURE)]).toEqual([['name'], ['name', 'umbrellaBrandId']]);
  });

  const mistakesOf = (kind: StructureKind, structure: Structure, changes: object) => findStructureMistakes(shownFields(kind, undefined, structure), { ...shownValues({}, undefined), ...changes }, structure);

  test('an empty form names everything that is missing', () => {
    expect(mistakesOf('venue', TWO_OWNERS, {})).toEqual({ name: 'missing', cityId: 'missing', address: 'missing', brandIds: 'missing', warehouseName: 'missing', legalEntityId: 'missing' });
    expect(mistakesOf('venue', STRUCTURE, VENUE)).toEqual({});
  });

  test('texts and brands have their limits', () => {
    expect(mistakesOf('city', STRUCTURE, { name: 'а'.repeat(101) })).toEqual({ name: 'too_long' });
    expect(mistakesOf('venue', STRUCTURE, { ...VENUE, name: 'а'.repeat(100) })).toEqual({ warehouseName: 'too_long' });
    expect(mistakesOf('venue', STRUCTURE, { ...VENUE, brandIds: Array.from({ length: 11 }, String) })).toEqual({ brandIds: 'too_long' });
  });

  test('a taken name is shown as it is written there', () => {
    expect(findTakenName(STRUCTURE.cities, 'приозерск ', undefined)).toBe('Приозёрск');
    expect(findTakenName(STRUCTURE.venues, 'Пицца на Речной', 'river')).toBeUndefined();
  });
});
