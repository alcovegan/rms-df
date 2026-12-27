import { expect, test, vi } from 'vitest';

import type { TextStorage } from '../lib/storage.ts';
import { keyOf } from './chosen-shortages.ts';
import { createReviewForm, type ReviewFormOptions } from './review-form.ts';
import { shortageOf } from './test-support/shortages.ts';

const OLGA = 'olga';
const chicken = shortageOf();
const oil = shortageOf({ stockItemId: 'oil', quantity: '0.0714285715' });

function createStorage(): TextStorage {
  const texts = new Map<string, string>();
  return { getItem: (key) => texts.get(key) ?? null, setItem: (key, text) => void texts.set(key, text), removeItem: (key) => void texts.delete(key) };
}

function create(changes: Partial<ReviewFormOptions> = {}) {
  const ids = ['first', 'second'];
  const send = vi.fn<ReviewFormOptions['send']>(async ({ body }) => ({ state: 'recorded', id: body.id }));
  const form = createReviewForm({ storage: createStorage(), send, createId: () => ids.shift() ?? 'no more', ...changes });
  form.chooseUser(OLGA);
  return { form, send };
}

test('sends every digit of what the server has told and nothing that only the page knows', async () => {
  const { form, send } = create();
  form.setChosen([keyOf(oil)], true);
  await form.send([oil]);
  expect(send).toHaveBeenCalledExactlyOnceWith({ userId: OLGA, body: { id: 'first', shortages: [{ countId: 'count', stockItemId: 'oil', quantity: '0.0714285715' }] } });
});

test('several are chosen and some of them are not any more', () => {
  const { form } = create();
  form.setChosen([keyOf(chicken), keyOf(oil)], true);
  form.setChosen([keyOf(oil)], true);
  expect(form.getState().entered.chosen).toEqual([keyOf(chicken), keyOf(oil)]);
  form.setChosen([keyOf(chicken)], false);
  expect(form.getState().entered.chosen).toEqual([keyOf(oil)]);
});

test('after a recording the person stays, nothing is chosen, and the next choice begins another review', async () => {
  const { form, send } = create();
  form.setChosen([keyOf(chicken)], true);
  await form.send([chicken]);
  expect(form.getState()).toMatchObject({ entered: { userId: OLGA, chosen: [] }, phase: { name: 'recorded', sent: { body: { id: 'first' } } } });
  form.setChosen([keyOf(oil)], true);
  expect(form.getState()).toEqual({ entered: { userId: OLGA, chosen: [keyOf(oil)] }, phase: { name: 'editing' } });
  await form.send([oil]);
  expect(send.mock.calls.map(([{ body }]) => body.id)).toEqual(['first', 'second']);
});

test('what is not open any more is not chosen either, and the words about the refusal stay', async () => {
  const { form } = create({ send: async () => ({ state: 'refused', refusal: 'changed_meanwhile' }) });
  form.setChosen([keyOf(chicken), keyOf(oil)], true);
  await form.send([chicken, oil]);
  form.keepOnly([keyOf(oil), 'another']);
  expect(form.getState()).toMatchObject({ entered: { chosen: [keyOf(oil)] }, phase: { name: 'editing', refusal: 'changed_meanwhile' } });
});

test('nobody has to look at the list again while nothing of the choice has gone', () => {
  const { form } = create();
  form.setChosen([keyOf(oil)], true);
  const onChange = vi.fn<() => void>();
  form.subscribe(onChange);
  form.keepOnly([keyOf(oil), keyOf(chicken)]);
  expect(onChange).not.toHaveBeenCalled();
});

test('without an answer the same review is repeated, whatever the list says meanwhile', async () => {
  const storage = createStorage();
  const { form } = create({ storage, send: async () => ({ state: 'unknown', trouble: 'server-down' }) });
  form.setChosen([keyOf(chicken)], true);
  await form.send([chicken]);
  form.setChosen([keyOf(oil)], true);
  form.keepOnly([]);
  const { form: again, send } = create({ storage });
  expect(again.getState()).toMatchObject({ phase: { name: 'unknown' }, entered: { chosen: [keyOf(chicken)] } });
  await again.send([]);
  expect(send).toHaveBeenCalledExactlyOnceWith({ userId: OLGA, body: { id: 'first', shortages: [{ countId: 'count', stockItemId: 'chicken', quantity: '0.8' }] } });
});
