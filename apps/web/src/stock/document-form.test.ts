import { describe, expect, test, vi } from 'vitest';

import type { TextStorage } from '../lib/storage.ts';
import type { ClockAnswer } from './ask-stock.ts';
import { createDocumentForm, type DocumentFormOptions } from './document-form.ts';
import type { Refusal, SendingOutcome, SentDocument } from './send-document.ts';

const NOW = '2026-12-24T09:00:00.000Z';
const LATER = '2026-12-24T09:30:00.000Z';
const RECORDED: SendingOutcome = {
  state: 'recorded',
  items: [{ stockItemId: 'chicken', name: 'Куриное филе', unit: 'kg', quantity: '14.5', cost: '5120', averagePrice: '353.10' }],
};
const NO_ANSWER: SendingOutcome = { state: 'unknown', trouble: 'server-down' };

/** Tells one moment after the other. The last one stays. */
function clockOf(first: ClockAnswer, ...more: ClockAnswer[]) {
  const askClock = vi.fn<() => Promise<ClockAnswer>>();
  const last = more.at(-1) ?? first;
  for (const answer of [first, ...more]) askClock.mockResolvedValueOnce(answer);
  return askClock.mockResolvedValue(last);
}
function at(now: string): ClockAnswer {
  return { state: 'answered', data: { now } };
}

/** The storage of one tab. */
function createTab(content: Record<string, string> = {}): TextStorage & { duplicate(): ReturnType<typeof createTab> } {
  const values = new Map(Object.entries(content));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
    duplicate: () => createTab(Object.fromEntries(values)),
  };
}

let lastId = 0;

function openForm(changes: Partial<DocumentFormOptions> = {}) {
  const send = vi.fn<(sent: SentDocument) => Promise<SendingOutcome>>().mockResolvedValue(RECORDED);
  const form = createDocumentForm({
    storage: createTab(),
    storageKey: 'receipt',
    send,
    askClock: clockOf(at(NOW)),
    createId: () => `id-${(lastId += 1)}`,
    ...changes,
  });
  form.open();
  const phase = () => form.getState().phase;
  const lines = () => form.getState().entered.lines;
  const firstLine = () => {
    const [line] = lines();
    if (!line) throw new Error('A form always has a line');
    return line;
  };
  const fill = (quantity = '9,5') => {
    form.choose({ userId: 'anna', warehouseId: 'pizza' });
    form.changeLine(firstLine().key, { stockItemId: 'chicken', quantity, price: '360' });
  };
  return { form, send, phase, lines, firstLine, fill };
}

test('a filled in form is sent and then shows what has become of the stock', async () => {
  const { form, send, phase, fill } = openForm();
  fill();

  await form.send();

  expect(send.mock.lastCall?.[0]).toMatchObject({
    userId: 'anna',
    body: {
      warehouseId: 'pizza',
      happenedAt: '2026-12-24T09:00:00.000Z',
      lines: [{ stockItemId: 'chicken', quantity: '9.5', price: '360' }],
    },
  });
  expect(phase()).toMatchObject({ name: 'recorded', items: [{ quantity: '14.5' }] });
});

test('the next document is empty and has another id, the person and the warehouse stay', async () => {
  const { form, send, fill, firstLine } = openForm();
  fill();
  await form.send();

  form.startNext();

  expect(form.getState().entered).toMatchObject({ userId: 'anna', warehouseId: 'pizza' });
  expect(firstLine()).toMatchObject({ stockItemId: '', quantity: '', price: '' });
  fill();
  await form.send();
  const ids = send.mock.calls.map(([{ body }]) => body.id);
  expect(new Set(ids).size).toBe(2);
});

test('two quick taps send it once', async () => {
  const { form, send, fill } = openForm();
  fill();

  await Promise.all([form.send(), form.send()]);

  expect(send).toHaveBeenCalledTimes(1);
});

describe('nobody knows whether the document is recorded', () => {
  async function loseAnswer(storage = createTab()) {
    const send = vi.fn<(sent: SentDocument) => Promise<SendingOutcome>>().mockResolvedValueOnce(NO_ANSWER).mockResolvedValue(RECORDED);
    const askClock = clockOf(at(NOW), at(LATER));
    const opened = openForm({ storage, send, askClock });
    opened.fill();
    await opened.form.send();
    return { ...opened, send, storage, askClock };
  }

  test('nothing can be changed, neither the values nor the lines nor the id', async () => {
    const { form, phase, firstLine } = await loseAnswer();
    const before = form.getState().entered;

    form.choose({ userId: 'petr', warehouseId: 'sushi' });
    form.changeLine(firstLine().key, { quantity: '1' });
    form.addLine();
    form.removeLine(firstLine().key);
    form.suggestWarehouse('sushi');
    form.startAnother();
    form.clear();

    expect(phase()).toEqual({ name: 'unknown', trouble: 'server-down' });
    expect(form.getState().entered).toEqual(before);
  });

  test('the button repeats exactly the same document, also its moment, and does not need the clock for it', async () => {
    const { form, send, phase, askClock } = await loseAnswer();

    await form.send();

    expect(askClock).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
    expect(phase().name).toBe('recorded');
  });

  test('after loading the page again it is the same: closed for changes and repeated without one', async () => {
    const { send: first, storage } = await loseAnswer();
    const { form, send, phase, firstLine } = openForm({ storage });

    expect(phase().name).toBe('unknown');
    form.changeLine(firstLine().key, { quantity: '1' });
    expect(firstLine().quantity).toBe('9,5');
    await form.send();

    expect(send.mock.lastCall).toEqual(first.mock.lastCall);
  });

  test('a page that is closed before any answer comes back in the same state', () => {
    const storage = createTab();
    const { form, fill } = openForm({ storage, send: () => new Promise(() => undefined) });
    fill();
    void form.send();

    return vi.waitFor(() => expect(openForm({ storage }).phase().name).toBe('unknown'));
  });

  test('a refusal of the repeated document opens the form again', async () => {
    const { form, send, phase, firstLine } = await loseAnswer();
    send.mockResolvedValueOnce({ state: 'refused', refusal: 'not_first_stocktake' });
    await form.send();
    expect(phase()).toEqual({ name: 'editing', refusal: 'not_first_stocktake' });

    form.changeLine(firstLine().key, { quantity: '1' });
    await form.send();

    const [first, , third] = send.mock.calls.map(([{ body }]) => body);
    expect(third?.lines).toMatchObject([{ quantity: '1' }]);
    expect(third?.id, 'the id was not taken').toBe(first?.id);
    expect(third?.happenedAt, 'it is another sending').toBe(LATER);
  });
});

describe('a refusal', () => {
  test('keeps what was entered, and a change takes the message away', async () => {
    const { form, phase, fill, firstLine } = openForm({ send: async () => ({ state: 'refused', refusal: 'not_found' }) });
    fill();
    await form.send();

    expect(phase()).toEqual({ name: 'editing', refusal: 'not_found' });
    expect(firstLine()).toMatchObject({ stockItemId: 'chicken', quantity: '9,5' });
    form.changeLine(firstLine().key, { stockItemId: 'egg' });
    expect(phase()).toEqual({ name: 'editing' });
  });

  test('of a duplicated tab: the id is taken until the values become another document', async () => {
    const tab = createTab();
    const first = openForm({ storage: tab });
    first.fill();
    const copy = tab.duplicate();
    await first.form.send();
    const send = vi
      .fn<(sent: SentDocument) => Promise<SendingOutcome>>()
      .mockResolvedValueOnce({ state: 'refused', refusal: 'recorded_differently' })
      .mockResolvedValue(RECORDED);
    const second = openForm({ storage: copy, send });
    second.fill('3');
    await second.form.send();

    second.form.changeLine(second.firstLine().key, { price: '370' });
    expect(second.phase(), 'another content does not help').toEqual({ name: 'editing', refusal: 'recorded_differently' });
    second.form.startAnother();
    expect(second.phase()).toEqual({ name: 'editing' });
    expect(second.firstLine()).toMatchObject({ stockItemId: 'chicken', quantity: '3', price: '370' });
    await second.form.send();

    const [refused, accepted] = send.mock.calls.map(([{ body }]) => body.id);
    expect(refused).toBe(first.send.mock.lastCall?.[0].body.id);
    expect(accepted).not.toBe(refused);
  });
});

describe('a form that is not needed any more', () => {
  async function refuse(refusal: Refusal, changes: Partial<DocumentFormOptions> = {}) {
    const send = vi
      .fn<(sent: SentDocument) => Promise<SendingOutcome>>()
      .mockResolvedValueOnce({ state: 'refused', refusal })
      .mockResolvedValue(RECORDED);
    const opened = openForm({ send, ...changes });
    opened.fill();
    await opened.form.send();
    return { ...opened, send };
  }

  test.each<Refusal>(['before_first_stocktake', 'recorded_differently'])(
    'is emptied after %s: the person and the warehouse stay, the id is another one',
    async (refusal) => {
      const { form, send, phase, lines, fill } = await refuse(refusal);
      form.addLine();

      form.clear();

      expect(phase()).toEqual({ name: 'editing' });
      expect(form.getState().entered).toMatchObject({ userId: 'anna', warehouseId: 'pizza' });
      expect(lines()).toMatchObject([{ stockItemId: '', quantity: '', price: '' }]);
      fill();
      await form.send();
      const [first, second] = send.mock.calls.map(([{ body }]) => body.id);
      expect(second).not.toBe(first);
    },
  );

  test('does not come back after loading the page again', async () => {
    const storage = createTab();
    const { form } = await refuse('before_first_stocktake', { storage });

    form.clear();

    expect(openForm({ storage }).firstLine()).toMatchObject({ stockItemId: '', quantity: '', price: '' });
  });

  test('keeps the warehouse until the person leaves the page, also if another one is suggested once more', async () => {
    const { form } = await refuse('not_found');
    const leave = form.open();
    form.clear();
    form.suggestWarehouse('sushi');
    expect(form.getState().entered.warehouseId).toBe('pizza');

    leave();
    form.suggestWarehouse('sushi');
    expect(form.getState().entered.warehouseId).toBe('sushi');
  });
});

describe('the moment of the document', () => {
  test('is asked from the database right before the sending, and not earlier', async () => {
    const askClock = clockOf(at(LATER));
    const { form, send, fill } = openForm({ askClock });
    fill();
    expect(askClock).not.toHaveBeenCalled();

    await form.send();

    expect(send.mock.lastCall?.[0].body.happenedAt).toBe(LATER);
  });

  test.each(['server-down', 'database-down'] as const)(
    'without it (%s) nothing is sent, and the form can be changed',
    async (trouble) => {
      const storage = createTab();
      const { form, send, phase, firstLine, fill } = openForm({ storage, askClock: clockOf({ state: trouble }, at(LATER)) });
      fill();

      await form.send();

      expect(send).not.toHaveBeenCalled();
      expect(phase()).toEqual({ name: 'editing', trouble });
      expect(firstLine()).toMatchObject({ stockItemId: 'chicken', quantity: '9,5', price: '360' });
      expect(openForm({ storage }).phase(), 'an ordinary draft').toEqual({ name: 'editing' });
      form.changeLine(firstLine().key, { quantity: '9' });
      expect(phase()).toEqual({ name: 'editing' });
      await form.send();
      expect(send).toHaveBeenCalledTimes(1);
      expect(send.mock.lastCall?.[0].body).toMatchObject({ happenedAt: LATER, lines: [{ quantity: '9' }] });
    },
  );

  test('a page that is closed while it is being asked leaves an ordinary draft', () => {
    const storage = createTab();
    const { form, send, fill } = openForm({ storage, askClock: () => new Promise(() => undefined) });
    fill();
    void form.send();

    const { phase, firstLine } = openForm({ storage });
    expect(send).not.toHaveBeenCalled();
    expect(phase()).toEqual({ name: 'editing' });
    expect(firstLine()).toMatchObject({ stockItemId: 'chicken', quantity: '9,5' });
  });
});

describe('a draft', () => {
  test('is there after loading the page again, also half of a number', () => {
    const storage = createTab();
    const { form, fill } = openForm({ storage });
    fill('9,');
    form.addLine();

    expect(openForm({ storage }).form.getState().entered).toEqual(form.getState().entered);
  });

  test('is gone after the document is recorded', async () => {
    const storage = createTab();
    const { form, fill } = openForm({ storage });
    fill();
    await form.send();

    expect(openForm({ storage }).firstLine()).toMatchObject({ stockItemId: '', quantity: '' });
  });

  test('that nobody can read any more is an empty form', () => {
    expect(openForm({ storage: createTab({ receipt: '{"id":1}' }) }).phase()).toEqual({ name: 'editing' });
  });

  test('takes the warehouse that was looked at last, but only until something is written', () => {
    const { form, firstLine } = openForm();
    form.suggestWarehouse('pizza');
    form.suggestWarehouse('sushi');
    form.changeLine(firstLine().key, { quantity: '1' });
    form.suggestWarehouse('coffee');

    expect(form.getState().entered.warehouseId).toBe('sushi');
  });
});

test('the result waits for a person who has left the page, and goes when they have seen it', async () => {
  const { promise, resolve } = Promise.withResolvers<SendingOutcome>();
  const { form, phase, fill } = openForm({ send: () => promise });
  const leave = form.open();
  fill();
  const sending = form.send();
  leave();
  resolve(RECORDED);
  await sending;

  const leaveAgain = form.open();
  expect(phase().name).toBe('recorded');
  leaveAgain();
  await vi.waitFor(() => expect(phase().name).toBe('editing'));
});

test('the last line is emptied instead of removed', () => {
  const { form, lines, firstLine, fill } = openForm();
  fill();

  form.removeLine(firstLine().key);

  expect(lines()).toMatchObject([{ stockItemId: '', quantity: '', price: '' }]);
});
