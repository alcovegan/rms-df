import { describe, expect, test, vi } from 'vitest';

import type { SendingOutcome } from '../forms/send.ts';
import type { TextStorage } from '../lib/storage.ts';
import type { SheetItem } from './ask-count.ts';
import { type CountContext, type CountFormOptions, createCountForm, type RecordedCount, sendCount, toShownCount } from './count-form.ts';
import { findCounted, findRest, firstPart, type SentCount } from './entered-count.ts';

const NOW = '2026-12-26T09:00:00.000Z';
const OIL: SheetItem = { stockItemId: 'oil', name: 'Масло', unit: 'l' };
const SALT: SheetItem = { stockItemId: 'salt', name: 'Соль', unit: 'kg' };
const ROW = { stockItemId: 'oil', name: 'Масло', unit: 'l', quantity: '3.2', cost: '1129.93', averagePrice: '353.10', bookQuantity: '4', quantityDifference: '-0.8', costDifference: '-282.48' } as const;
const RECORDED: SendingOutcome<RecordedCount> = { state: 'recorded', items: [ROW] };

function createStorage(): TextStorage {
  const values = new Map<string, string>();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => void values.set(key, value), removeItem: (key) => void values.delete(key) };
}

let lastId = 0;
function openForm(changes: Partial<CountFormOptions> = {}) {
  const send = vi.fn<(sent: SentCount) => Promise<SendingOutcome<RecordedCount>>>().mockResolvedValue(RECORDED);
  const storage = changes.storage ?? createStorage();
  const form = createCountForm({ storage, send, askClock: async () => ({ state: 'answered', data: { now: NOW } }), createId: () => `id-${(lastId += 1)}`, ...changes });
  form.open();
  form.chooseUser('anna');
  form.chooseWarehouse('pizza');
  return { form, send, storage, typed: () => form.getState().entered.quantities };
}
const about = (...counted: SheetItem[]): CountContext => ({ userName: 'Анна', warehouseName: 'Склад пиццы', counted, isPart: false });

test('what was typed is sent as exact numbers at the moment of sending', async () => {
  const { form, send } = openForm();
  form.changeQuantity('oil', '3,2');
  form.changeQuantity('salt', '0');

  await form.send(about(OIL, SALT));

  expect(send.mock.lastCall?.[0]).toMatchObject({
    userId: 'anna',
    body: { warehouseId: 'pizza', happenedAt: NOW, lines: [{ stockItemId: 'oil', quantity: '3.2' }, { stockItemId: 'salt', quantity: '0' }] },
  });
});

describe('every warehouse has a draft of its own', () => {
  test('another one begins empty, and going back brings the first one again, also after loading the page', () => {
    const { form, storage, typed } = openForm();
    form.changeQuantity('oil', '9,');
    form.chooseWarehouse('sushi');
    form.changeQuantity('oil', '19');
    form.chooseWarehouse('pizza');

    expect(typed()).toEqual({ pizza: { oil: '9,' }, sushi: { oil: '19' } });
    expect(openForm({ storage }).typed()).toEqual({ pizza: { oil: '9,' }, sushi: { oil: '19' } });
  });

  test('recording or emptying one leaves the other one as it is', async () => {
    for (const finish of ['send', 'clear'] as const) {
      const { form, storage, typed } = openForm();
      form.chooseWarehouse('sushi');
      form.changeQuantity('oil', '19');
      form.chooseWarehouse('pizza');
      form.changeQuantity('oil', '9');

      if (finish === 'send') await form.send(about(OIL));
      else form.clear();

      expect(typed(), `after ${finish}`).toEqual({ sushi: { oil: '19' } });
      expect(openForm({ storage }).form.getState().entered, `after ${finish}`).toMatchObject({ userId: 'anna', warehouseId: 'pizza', quantities: { sushi: { oil: '19' } } });
    }
  });
});

test('of a count that went only in part the rest stays typed, and the part knows about it', async () => {
  const { form, storage, send, typed } = openForm();
  form.changeQuantity('oil', '9');
  form.changeQuantity('salt', '2,5');

  await form.send({ ...about(OIL), isPart: true });

  expect(send.mock.lastCall?.[0].body.lines).toEqual([{ stockItemId: 'oil', quantity: '9' }]);
  expect(typed()).toEqual({ pizza: { salt: '2,5' } });
  const again = openForm({ storage });
  const id = send.mock.lastCall?.[0].body.id ?? '';
  expect(findRest(again.form.getState().entered, id)).toEqual({ warehouseId: 'pizza', size: 1 });
  expect(findRest(again.form.getState().entered, 'another count')).toBeUndefined();
  again.form.chooseWarehouse('sushi');
  expect(findRest(again.form.getState().entered, id), 'wherever the person counts meanwhile').toEqual({ warehouseId: 'pizza', size: 1 });
  again.form.chooseWarehouse('pizza');
  await again.form.send(about(SALT));
  expect(again.form.getState().entered).toMatchObject({ quantities: {}, parts: {} });
});

test('more than two hundred quantities go in two counts, in the order of the sheet, and nothing has to be typed twice', async () => {
  const sheet = Array.from({ length: 230 }, (_, index): SheetItem => ({ stockItemId: `item-${index}`, name: `Специя ${index}`, unit: 'piece' }));
  const { form, send } = openForm();
  // The last ones first: the order of typing does not matter. The first 25 were not counted.
  for (const { stockItemId } of sheet.slice(25).toReversed()) form.changeQuantity(stockItemId, '9');
  const counted = () => findCounted(form.getState().entered, sheet);

  await form.send({ ...about(...firstPart(counted())), isPart: true });
  form.open();

  const idsOf = (body: SentCount['body'] | undefined) => body?.lines.map(({ stockItemId }) => stockItemId);
  expect(idsOf(send.mock.lastCall?.[0].body)).toEqual(sheet.slice(25, 225).map(({ stockItemId }) => stockItemId));
  expect(counted()).toEqual(sheet.slice(225));
});

describe('the warehouse that was looked at last', () => {
  test('is suggested once for every visit, and the person decides after that', () => {
    const { form } = openForm();
    form.changeQuantity('oil', '9');
    form.suggestWarehouse('sushi');
    expect(form.getState().entered).toMatchObject({ warehouseId: 'sushi', quantities: { pizza: { oil: '9' } } });

    form.chooseWarehouse('pizza');
    form.suggestWarehouse('sushi');
    expect(form.getState().entered.warehouseId).toBe('pizza');
    form.open();
    form.suggestWarehouse('sushi');
    expect(form.getState().entered.warehouseId).toBe('sushi');
  });

  test('does not touch a count whose fate is not known', async () => {
    const { form } = openForm({ send: async () => ({ state: 'unknown', trouble: 'server-down' }) });
    form.changeQuantity('oil', '9');
    await form.send(about(OIL));

    form.open();
    form.suggestWarehouse('sushi');

    expect(form.getState()).toMatchObject({ entered: { warehouseId: 'pizza', quantities: { pizza: { oil: '9' } } }, phase: { name: 'unknown' } });
  });
});

test('without the time of the server nothing is sent', async () => {
  const { form, send } = openForm({ askClock: async () => ({ state: 'database-down' }) });
  form.changeQuantity('oil', '9');

  await form.send(about(OIL));

  expect(send).not.toHaveBeenCalled();
  expect(form.getState()).toMatchObject({ phase: { name: 'editing', trouble: 'database-down' }, entered: { quantities: { pizza: { oil: '9' } } } });
});

test('a missing opening balance is a clear answer: the count is not recorded', async () => {
  const sent: SentCount = { userId: 'anna', userName: 'Анна', warehouseName: 'Склад', isPart: false, body: { id: '1', warehouseId: 'pizza', happenedAt: NOW, lines: [] } };

  expect(await sendCount(async () => Response.json({ error: 'no_opening_balance' }, { status: 409 }), sent)).toMatchObject({ state: 'refused', refusal: 'no_opening_balance' });
});

const LINES = [{ stockItemId: 'oil', quantity: '3.2' }, { stockItemId: 'salt', quantity: '2' }];

test('what was counted is what was sent, also if the stock has changed before the answer came', () => {
  const sent: SentCount = { userId: 'anna', userName: 'Анна', warehouseName: 'Склад', isPart: false, body: { id: '1', warehouseId: 'pizza', happenedAt: NOW, lines: LINES } };

  // Five litres have come after the moment of the count, and only then it got through.
  expect(toShownCount(sent, { items: [{ ...ROW, quantity: '8.2' }] }).lines).toMatchObject([{ counted: '3.2', bookQuantity: '4' }]);
});

test('right after the recording the result has the same figures as its own address', () => {
  const sent: SentCount = { userId: 'anna', userName: 'Анна', warehouseName: 'Склад', isPart: false, body: { id: '1', warehouseId: 'pizza', happenedAt: NOW, lines: LINES } };
  const difference = { bookQuantity: '4', quantityDifference: '-0.8', costDifference: '-282.48' };
  const salt = { ...ROW, stockItemId: 'salt', name: 'Соль', unit: 'kg', quantity: '2', bookQuantity: '1', quantityDifference: '1', costDifference: '20.5' } as const;

  expect(toShownCount(sent, { items: [ROW, salt] })).toMatchObject({
    userName: 'Анна',
    warehouseId: 'pizza',
    warehouseName: 'Склад',
    happenedAt: NOW,
    lines: [{ name: 'Масло', counted: '3.2', ...difference, atRecording: difference }, { counted: '2' }],
    shortageCost: '282.48',
    surplusCost: '20.5',
  });
});
