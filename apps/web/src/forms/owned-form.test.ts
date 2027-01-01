import { expect, test, vi } from 'vitest';
import { z } from 'zod';

import type { TextStorage } from '../lib/storage.ts';
import type { SendingOutcome } from './send.ts';
import { createSendingForm } from './sending-form.ts';
import { findUnsent } from './written.ts';

const enteredSchema = z.object({ userId: z.string(), warehouseId: z.string(), lines: z.array(z.object({ key: z.string(), quantity: z.string() })) });
const sentSchema = z.object({ userId: z.string(), body: z.object({ id: z.string() }) });
type Entered = z.infer<typeof enteredSchema>;
type Sent = z.infer<typeof sentSchema>;
type Outcome = SendingOutcome<object>;

const KEY = 'rms:draft:goods_receipt';
const ANNA = 'anna';
const BORIS = 'boris';

function createStorage(): TextStorage & Pick<Storage, 'key' | 'length'> {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
    key: (place) => [...values.keys()][place] ?? null,
    get length() {
      return values.size;
    },
  };
}

let lastId = 0;
const createId = () => `id-${(lastId += 1)}`;

function open(storage: TextStorage, owner: string | undefined, outcomes: Outcome[] = []) {
  const send = vi.fn<(sent: Sent) => Promise<Outcome>>(async () => outcomes.shift() ?? { state: 'recorded' });
  const form = createSendingForm<Entered, Sent, object, void>({
    owner,
    storage,
    storageKey: KEY,
    enteredSchema,
    sentSchema,
    createEmpty: (last) => ({ userId: last?.userId ?? '', warehouseId: last?.warehouseId ?? '', lines: [{ key: createId(), quantity: '' }] }),
    prepare: async (id, { userId }) => ({ sent: { userId, body: { id } } }),
    send,
    createId,
  });
  const type = (quantity: string) => form.change({ ...form.getState().entered, lines: [{ key: 'line', quantity }] });
  return { form, send, type, quantity: () => form.getState().entered.lines[0]?.quantity };
}

test('what a person has typed is theirs: another one gets an empty form, and it waits until the first one is back', () => {
  const storage = createStorage();
  open(storage, ANNA).type('9,5');
  const boris = open(storage, BORIS);
  expect(boris.quantity()).toBe('');
  boris.type('1');
  boris.form.clear();
  expect(open(storage, ANNA).quantity()).toBe('9,5');
});

test('the author is the owner of the form, also of the next one', async () => {
  const { form, send, type } = open(createStorage(), ANNA);
  for (const quantity of ['1', '2']) {
    type(quantity);
    await form.send();
    form.startNext();
  }
  expect(send.mock.calls.map(([{ userId }]) => userId)).toEqual([ANNA, ANNA]);
});

const OLD = { id: 'old', entered: { userId: ANNA, warehouseId: 'pizza', lines: [{ key: 'a', quantity: '7' }] } };

test('a draft from before there was signing in goes to the person whom it names', () => {
  const storage = createStorage();
  storage.setItem(KEY, JSON.stringify(OLD));
  expect(open(storage, BORIS).quantity()).toBe('');
  expect(open(storage, ANNA).quantity()).toBe('7');
  expect(storage.getItem(KEY), 'and nobody finds it again in its old place').toBeNull();
  expect(open(storage, ANNA).quantity()).toBe('7');
});

test('one that was sent before and never answered is repeated word for word', async () => {
  const storage = createStorage();
  const sent = { userId: ANNA, body: { id: 'old' } };
  storage.setItem(KEY, JSON.stringify({ ...OLD, sent }));
  const { form, send } = open(storage, ANNA);
  expect(form.getState().phase).toEqual({ name: 'unknown' });
  await form.send();
  expect(send).toHaveBeenCalledExactlyOnceWith(sent);
});

test('an old draft takes the place of one in which nothing is written, and of no other', () => {
  const storage = createStorage();
  const first = open(storage, ANNA);
  first.form.change({ ...first.form.getState().entered, warehouseId: 'sushi' });
  storage.setItem(KEY, JSON.stringify(OLD));
  expect(open(storage, ANNA).quantity()).toBe('7');
  storage.setItem(KEY, JSON.stringify({ ...OLD, entered: { ...OLD.entered, lines: [{ key: 'a', quantity: '8' }] } }));
  expect(open(storage, ANNA).quantity()).toBe('7');
});

test.each(['user_unknown', 'user_changed'] as const)('%s: nothing is recorded, and the form stays as it was', async (refusal) => {
  const storage = createStorage();
  const { form, type, quantity } = open(storage, ANNA, [{ state: 'refused', refusal }]);
  type('9,5');
  await form.send();
  expect(form.getState().phase).toEqual({ name: 'editing' });
  expect(quantity()).toBe('9,5');
  expect(open(storage, ANNA).form.getState().phase).toEqual({ name: 'editing' });
});

test('what was sent before the session ended keeps its id: nobody knows what has become of it', async () => {
  const storage = createStorage();
  const { form, send, type } = open(storage, ANNA, [{ state: 'unknown', trouble: 'server-down' }, { state: 'refused', refusal: 'user_unknown' }]);
  type('9,5');
  await form.send();
  await form.send();
  expect(form.getState().phase).toEqual({ name: 'unknown' });
  expect(open(storage, ANNA).form.getState().phase).toEqual({ name: 'unknown' });
  await form.send();
  expect(new Set(send.mock.calls.map(([{ body }]) => body.id)).size).toBe(1);
  expect(form.getState().phase).toMatchObject({ name: 'recorded' });
});

test('only what is really written keeps somebody from signing out without a word', async () => {
  const storage = createStorage();
  const { form, type } = open(storage, ANNA, [{ state: 'unknown', trouble: 'server-down' }]);
  form.change({ ...form.getState().entered, warehouseId: 'sushi' });
  expect(findUnsent(storage, ANNA), 'a warehouse that the page itself has suggested').toEqual([]);
  type('9,5');
  expect(findUnsent(storage, ANNA)).toEqual(['goods_receipt']);
  expect(findUnsent(storage, BORIS)).toEqual([]);
  await form.send();
  expect(findUnsent(storage, ANNA), 'nobody knows what has become of it').toEqual(['goods_receipt']);
  await form.send();
  expect(findUnsent(storage, ANNA)).toEqual([]);
});
