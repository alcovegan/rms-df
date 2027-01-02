import { expect, test, vi } from 'vitest';
import { z } from 'zod';

import { onIdentityRefused } from '../lib/identity-refusals.ts';
import { type SendingOutcome, sendToServer } from './send.ts';
import { createSendingForm } from './sending-form.ts';

const schema = z.object({ text: z.string() });
type Values = z.infer<typeof schema>;
type Outcome = SendingOutcome<object>;
const NOT_ALLOWED: Outcome = { state: 'refused', refusal: 'not_allowed' };
const NO_ANSWER: Outcome = { state: 'unknown', trouble: 'server-down' };

function open(...outcomes: Outcome[]) {
  const sentIds: string[] = [];
  let lastId = 0;
  const form = createSendingForm<Values, Values & { id: string }, object, void>({
    owner: 'igor',
    storage: undefined,
    storageKey: 'rms:draft:test',
    enteredSchema: schema,
    sentSchema: schema.extend({ id: z.string() }),
    createEmpty: () => ({ text: '' }),
    prepare: async (id, entered) => ({ sent: { ...entered, id } }),
    send: async ({ id }) => {
      sentIds.push(id);
      return outcomes.shift() ?? { state: 'recorded' };
    },
    createId: () => `id-${(lastId += 1)}`,
  });
  form.change({ text: '9,5' });
  return { form, sentIds };
}

test('a role that was taken meanwhile: what was typed stays', async () => {
  const { form } = open(NOT_ALLOWED);
  await form.send();
  expect(form.getState()).toMatchObject({ entered: { text: '9,5' }, phase: { name: 'editing', refusal: 'not_allowed' } });
});

test('it had been sent before without an answer: nobody says that it is not recorded, and it is repeated as it was when the role is back', async () => {
  const { form, sentIds } = open(NO_ANSWER, NOT_ALLOWED);
  await form.send();
  await form.send();
  expect(form.getState()).toMatchObject({ entered: { text: '9,5' }, phase: { name: 'unknown', refusal: 'not_allowed' } });
  await form.send();
  expect(form.getState().phase).toMatchObject({ name: 'recorded' });
  expect(sentIds).toEqual(['id-1', 'id-1', 'id-1']);
});

test('the same for a warehouse that is not found any more', async () => {
  const { form } = open(NO_ANSWER, { state: 'refused', refusal: 'not_found' });
  await form.send();
  await form.send();
  expect(form.getState().phase).toMatchObject({ name: 'editing', refusal: 'not_found', wasUnknown: true });
});

test('forgetting takes what the server has told and leaves what was typed', async () => {
  const lacking = open({ state: 'refused', refusal: 'not_enough', shortages: [{ stockItemId: 'rice', name: 'Рис', unit: 'kg', needed: '2', available: '1.5' }] }).form;
  await lacking.send();
  lacking.forget();
  expect(lacking.getState()).toEqual({ entered: { text: '9,5' }, phase: { name: 'editing' } });
  const refused = open(NOT_ALLOWED).form;
  await refused.send();
  refused.forget();
  expect(refused.getState(), 'the role is back, or it was taken before this refusal').toEqual({ entered: { text: '9,5' }, phase: { name: 'editing' } });
  const unknown = open(NO_ANSWER, NOT_ALLOWED).form;
  await unknown.send();
  await unknown.send();
  unknown.forget();
  expect(unknown.getState().phase).toEqual({ name: 'unknown' });
  const recorded = open().form;
  await recorded.send();
  recorded.forget();
  expect(recorded.getState()).toEqual({ entered: { text: '' }, phase: { name: 'editing' } });
});

test.each(['not_allowed', 'owner_keeps_role'] as const)('%s is an answer of our own server', async (error) => {
  const answer: typeof fetch = async () => Response.json({ error }, { status: 403 });
  expect(await sendToServer(answer, { url: '/api/users', userId: 'igor', body: {}, answer: z.object({}) })).toEqual({ state: 'refused', refusal: error });
});

test('the page knows the new role before the form says that it was refused', async () => {
  const order: string[] = [];
  const listener = vi.fn<() => Promise<void>>(async () => {
    await Promise.resolve();
    order.push('role');
  });
  const stop = onIdentityRefused(listener);
  const answer: typeof fetch = async () => Response.json({ error: 'not_allowed' }, { status: 403 });
  await sendToServer(answer, { url: '/api/goods-receipts', userId: 'igor', body: {}, answer: z.object({}) });
  order.push('refusal');
  stop();
  expect(order).toEqual(['role', 'refusal']);
});
