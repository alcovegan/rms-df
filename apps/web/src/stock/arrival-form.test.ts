import { beforeEach, expect, test, vi } from 'vitest';

import type { TextStorage } from '../lib/storage.ts';
import type { ClockAnswer } from './ask-stock.ts';
import { createDocumentForm } from './document-form.ts';
import type { SendingOutcome, SentDocument } from './send-document.ts';

const NOW = '2026-12-27T16:00:00.000Z';
const RECORDED: SendingOutcome = { state: 'recorded', items: [] };
const LOST: SendingOutcome = { state: 'unknown', trouble: 'server-down' };

beforeEach(() => vi.stubEnv('TZ', 'Europe/Moscow'));

function createTab(content: Record<string, string> = {}): TextStorage {
  const values = new Map(Object.entries(content));
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => void values.set(key, value), removeItem: (key) => void values.delete(key) };
}

let lastId = 0;

/** A receipt in which only the moment is open. */
function openForm(storage = createTab(), ...outcomes: readonly SendingOutcome[]) {
  const send = vi.fn<(sent: SentDocument) => Promise<SendingOutcome>>().mockResolvedValue(RECORDED);
  for (const outcome of outcomes) send.mockResolvedValueOnce(outcome);
  const askClock = vi.fn<() => Promise<ClockAnswer>>().mockResolvedValue({ state: 'answered', data: { now: NOW } });
  const form = createDocumentForm({ owner: 'anna', storage, storageKey: 'receipt', send, askClock, createId: () => `id-${(lastId += 1)}` });
  form.open();
  const entered = () => form.getState().entered;
  const sentMoments = () => send.mock.calls.map(([{ body }]) => body.happenedAt);
  return { form, entered, askClock, sentMoments, phase: () => form.getState().phase };
}

test('«Раньше» sends the typed moment and not the one of the sending', async () => {
  const { form, sentMoments } = openForm();
  form.choose({ isEarlier: true, cameAt: '2026-12-27T08:30' });

  await form.send();

  expect(sentMoments()).toEqual(['2026-12-27T05:30:00.000Z']);
});

test('back to «Сейчас»: the typed moment is not sent', async () => {
  const { form, sentMoments } = openForm();
  form.choose({ isEarlier: true, cameAt: '2026-12-27T08:30' });
  form.choose({ isEarlier: false });

  await form.send();

  expect(sentMoments()).toEqual([NOW]);
});

test('a moment that the server says has not come yet stays in the form, and nothing is sent until it is another one', async () => {
  const { form, phase, entered, sentMoments } = openForm();
  form.choose({ isEarlier: true, cameAt: '2026-12-27T19:01' });

  await form.send();

  expect(phase()).toEqual({ name: 'editing', aheadOf: NOW });
  expect(entered().cameAt).toBe('2026-12-27T19:01');
  form.choose({ cameAt: '2026-12-27T19:00' });
  expect(phase()).toEqual({ name: 'editing' });
  await form.send();
  expect(sentMoments()).toEqual([NOW]);
});

test('the same moment can be sent as soon as it has come', async () => {
  const { form, askClock, sentMoments } = openForm();
  form.choose({ isEarlier: true, cameAt: '2026-12-27T19:01' });
  await form.send();
  askClock.mockResolvedValue({ state: 'answered', data: { now: '2026-12-27T16:01:00.000Z' } });

  await form.send();

  expect(sentMoments()).toEqual(['2026-12-27T16:01:00.000Z']);
});

test('«Раньше» without a moment never becomes a receipt of now', async () => {
  const { form, phase, sentMoments } = openForm();
  form.choose({ isEarlier: true });

  await form.send();

  expect(sentMoments()).toEqual([]);
  expect(phase()).toEqual({ name: 'editing' });
});

test('the answer is lost: the choice and the moment are there after loading the page again, and the repeat says the same', async () => {
  const storage = createTab();
  const first = openForm(storage, LOST);
  first.form.choose({ isEarlier: true, cameAt: '2026-12-27T08:30' });
  await first.form.send();

  const second = openForm(storage);
  expect(second.entered()).toMatchObject({ isEarlier: true, cameAt: '2026-12-27T08:30' });
  await second.form.send();

  expect(second.sentMoments()).toEqual(first.sentMoments());
  expect(second.askClock).not.toHaveBeenCalled();
});

test('the next receipt and an emptied one begin with «Сейчас»', async () => {
  const { form, entered } = openForm();
  form.choose({ isEarlier: true, cameAt: '2026-12-27T08:30' });
  form.clear();
  expect(entered().isEarlier ?? false).toBe(false);

  form.choose({ isEarlier: true, cameAt: '2026-12-27T08:30' });
  await form.send();
  form.startNext();
  expect(entered().isEarlier ?? false).toBe(false);
  expect(entered().cameAt ?? '').toBe('');
});

test('a draft from before the moments is one of now', async () => {
  const entered = { userId: 'anna', warehouseId: 'pizza', lines: [{ key: '1', stockItemId: 'chicken', quantity: '9,5', price: '360' }] };
  const { form, sentMoments } = openForm(createTab({ receipt: JSON.stringify({ id: 'old', entered }) }));

  await form.send();

  expect(sentMoments()).toEqual([NOW]);
});
