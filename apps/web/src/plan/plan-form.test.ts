import { describe, expect, test, vi } from 'vitest';

import type { TextStorage } from '../lib/storage.ts';
import { findPlanMistakes } from './entered-plan.ts';
import { createPlanForm, type PlanFormOptions } from './plan-form.ts';

const VENUE = '019b7000-0000-7000-8000-000000000301';
const OLGA = 'olga';
const IDS = ['first', 'second', 'third'];

function createStorage(): TextStorage {
  const texts = new Map<string, string>();
  return { getItem: (key) => texts.get(key) ?? null, setItem: (key, text) => void texts.set(key, text), removeItem: (key) => void texts.delete(key) };
}

function create(changes: Partial<PlanFormOptions> = {}) {
  const ids = [...IDS];
  const send = vi.fn<PlanFormOptions['send']>(async ({ body }) => ({ state: 'recorded', id: body.id }));
  const form = createPlanForm({ venueId: VENUE, storage: createStorage(), send, createId: () => ids.shift() ?? 'no more', ...changes });
  return { form, send };
}

describe('the form of a target', () => {
  test('sends what was typed with a point instead of a comma, and names the venue', async () => {
    const { form, send } = create();
    form.choose({ userId: OLGA, percent: '13,5' });
    await form.send(undefined);
    expect(send).toHaveBeenCalledExactlyOnceWith({ userId: OLGA, body: { id: 'first', venueId: VENUE, percent: '13.5' } });
    expect(form.getState().phase.name).toBe('recorded');
  });

  test('without an answer it can only be repeated as it was, also after loading the page again', async () => {
    const storage = createStorage();
    const { form } = create({ storage, send: async () => ({ state: 'unknown', trouble: 'server-down' }) });
    form.choose({ userId: OLGA, percent: '13' });
    await form.send(undefined);
    form.choose({ percent: '20' });
    const { form: again, send } = create({ storage, createId: () => 'another' });
    expect(again.getState()).toMatchObject({ phase: { name: 'unknown' }, entered: { percent: '13' } });
    await again.send(undefined);
    expect(send).toHaveBeenCalledExactlyOnceWith({ userId: OLGA, body: { id: 'first', venueId: VENUE, percent: '13' } });
  });

  test('every venue has a draft of its own', () => {
    const storage = createStorage();
    create({ storage }).form.choose({ percent: '17' });
    expect(create({ storage, venueId: 'other' }).form.getState().entered.percent).toBe('');
    expect(create({ storage }).form.getState().entered.percent).toBe('17');
  });
});

test.each([
  ['13', undefined],
  ['13,5', undefined],
  ['100', undefined],
  ['0,1', undefined],
  ['', 'missing'],
  ['0', 'zero'],
  ['-1', 'negative'],
  ['100,1', 'too_large'],
  ['13,55', 'too_many_places'],
  ['тринадцать', 'not_a_number'],
])('%j as a target: %s', (percent, mistake) => {
  expect(findPlanMistakes({ userId: OLGA, percent }, [{ id: OLGA }]).percent).toBe(mistake);
});

test('somebody has to be chosen, and they have to be in the list', () => {
  expect(findPlanMistakes({ userId: '', percent: '13' }, [{ id: OLGA }])).toEqual({ isUserMissing: true, count: 1 });
  expect(findPlanMistakes({ userId: 'gone', percent: '' }, [{ id: OLGA }]).count).toBe(2);
});
