import { expect, test, vi } from 'vitest';
import { z } from 'zod';

import type { TextStorage } from '../lib/storage.ts';
import type { SendingOutcome } from './send.ts';
import { createSendingForm } from './sending-form.ts';

/** A form of which only a part is recorded at once: two shelves, and one of them is sent. */
const enteredSchema = z.object({ userId: z.string(), shelf: z.string(), typed: z.record(z.string(), z.string()) });
const sentSchema = z.object({ id: z.string(), shelf: z.string() });
type Entered = z.infer<typeof enteredSchema>;
type Sent = z.infer<typeof sentSchema>;

function without(typed: Entered['typed'], shelf: string): Entered['typed'] {
  return Object.fromEntries(Object.entries(typed).filter(([name]) => name !== shelf));
}

function createStorage(): TextStorage {
  const values = new Map<string, string>();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => void values.set(key, value), removeItem: (key) => void values.delete(key) };
}

let lastId = 0;
function openForm(storage: TextStorage, send = vi.fn<(sent: Sent) => Promise<SendingOutcome<object>>>().mockResolvedValue({ state: 'recorded' })) {
  const form = createSendingForm<Entered, Sent, object, void>({
    owner: 'anna',
    storage,
    storageKey: 'shelves',
    enteredSchema,
    sentSchema,
    createEmpty: (last) => ({ userId: 'anna', shelf: last?.shelf ?? '', typed: without(last?.typed ?? {}, last?.shelf ?? '') }),
    leaveRest: ({ typed, ...rest }, sent) => ({ ...rest, typed: without(typed, sent.shelf) }),
    prepare: async (id, { shelf }) => ({ sent: { id, shelf } }),
    send,
    createId: () => `id-${(lastId += 1)}`,
  });
  form.open();
  return { form, send };
}
const TWO_SHELVES: Entered = { userId: 'anna', shelf: 'left', typed: { left: '3', right: '5' } };
const ONLY_RIGHT = { userId: 'anna', shelf: 'left', typed: { right: '5' } };

test('what was not recorded stays in the form, also if the page is loaded again before anybody goes on', async () => {
  const storage = createStorage();
  const { form } = openForm(storage);
  form.change(TWO_SHELVES);

  await form.send();

  expect(form.getState().phase).toMatchObject({ name: 'recorded', sent: { shelf: 'left' } });
  expect(openForm(storage).form.getState()).toEqual({ entered: ONLY_RIGHT, phase: { name: 'editing' } });
  form.startNext();
  expect(form.getState()).toEqual({ entered: ONLY_RIGHT, phase: { name: 'editing' } });
});

test('the rest goes under an id of its own', async () => {
  const { form, send } = openForm(createStorage());
  form.change(TWO_SHELVES);
  await form.send();
  form.startNext();
  await form.send();

  expect(new Set(send.mock.calls.map(([{ id }]) => id)).size).toBe(2);
});

test('emptying the form takes only what belongs to it, also after loading the page again', () => {
  const storage = createStorage();
  const { form } = openForm(storage);
  form.change(TWO_SHELVES);

  form.clear();

  expect(form.getState().entered).toEqual(ONLY_RIGHT);
  expect(openForm(storage).form.getState().entered).toEqual(ONLY_RIGHT);
});

test('while nobody knows the fate of it, everything stays', async () => {
  const storage = createStorage();
  const { form } = openForm(storage, vi.fn<(sent: Sent) => Promise<SendingOutcome<object>>>().mockResolvedValue({ state: 'unknown', trouble: 'server-down' }));
  form.change(TWO_SHELVES);

  await form.send();

  expect(openForm(storage).form.getState()).toEqual({ entered: TWO_SHELVES, phase: { name: 'unknown' } });
});
