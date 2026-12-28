import { describe, expect, test, vi } from 'vitest';

import { type Order, orderSchema } from '../purchases/ask-orders.ts';
import { createDocumentForm, type DocumentFormOptions } from './document-form.ts';
import { findNewReceipts, findNotCome } from './order-lines.ts';

interface LineOfOrder {
  readonly item: string;
  readonly quantityDifference?: string | null;
}

function orderOf(id: string, lines: readonly LineOfOrder[], warehouse = 'pizza'): Order {
  return orderSchema.parse({
    id,
    at: '2026-12-24T09:00:00.000Z',
    userName: 'Анна Волкова',
    supplier: { id: 'farm', name: 'Ферма' },
    warehouse: { id: warehouse, name: 'Склад' },
    state: 'waiting',
    lines: lines.map(({ item, quantityDifference = null }) => ({
      stockItemId: item,
      name: item,
      unit: 'kg',
      quantity: '10',
      agreedPrice: '350',
      received: '0',
      quantityDifference,
      prices: [],
      overpaid: null,
    })),
    notOrdered: [],
    overpaid: null,
    receipts: [],
  });
}
const FARM = orderOf('farm-order', [{ item: 'chicken' }, { item: 'egg' }, { item: 'oil' }]);

function openForm(changes: Partial<DocumentFormOptions> = {}) {
  let lastId = 0;
  const send = vi.fn<DocumentFormOptions['send']>().mockResolvedValue({ state: 'recorded', items: [] });
  const form = createDocumentForm({
    storage: undefined,
    storageKey: 'receipt',
    send,
    askClock: async () => ({ state: 'answered', data: { now: '2026-12-24T09:00:00.000Z' } }),
    createId: () => `id-${(lastId += 1)}`,
    ...changes,
  });
  const entered = () => form.getState().entered;
  const lines = () => entered().lines.map(({ stockItemId, quantity, price }) => [stockItemId, quantity, price]);
  /** Fills the last line. */
  const type = (stockItemId: string, quantity: string, price: string) => form.changeLine(entered().lines.at(-1)?.key ?? '', { stockItemId, quantity, price });
  return { form, send, entered, lines, type };
}

describe('the choice of an order', () => {
  test('brings an empty line for every ordered item: nothing is taken over in silence', () => {
    const { form, lines, entered } = openForm();
    form.chooseOrder(FARM);

    expect(entered().purchaseOrderId).toBe('farm-order');
    expect(lines()).toEqual([['chicken', '', ''], ['egg', '', ''], ['oil', '', '']]);
  });

  test('keeps what has been typed and makes no second line for it', () => {
    const { form, lines, type } = openForm();
    type('egg', '29', '12,5');
    form.addLine();
    type('garlic', '', '200');
    form.addLine();
    type('salt', '', '');
    form.chooseOrder(FARM);

    expect(lines()).toEqual([['chicken', '', ''], ['egg', '29', '12,5'], ['oil', '', ''], ['garlic', '', '200']]);
  });

  test('another order takes the place of the first one, and what was typed stays', () => {
    const { form, lines, entered } = openForm();
    form.chooseOrder(FARM);
    form.changeLine(entered().lines[0]?.key ?? '', { quantity: '9' });
    form.chooseOrder(orderOf('other', [{ item: 'oil' }]));

    expect(lines()).toEqual([['oil', '', ''], ['chicken', '9', '']]);
  });

  test('of an order that has come in part only what is still lacking', () => {
    const { form, lines } = openForm();
    form.chooseOrder(orderOf('part', [{ item: 'chicken', quantityDifference: '0' }, { item: 'egg', quantityDifference: '-4' }, { item: 'oil', quantityDifference: '1' }]));

    expect(lines()).toEqual([['egg', '', '']]);
  });

  test('without an order the untouched lines go, and one stays to begin with', () => {
    const { form, lines, entered } = openForm();
    form.chooseOrder(FARM);
    form.chooseOrder(undefined);

    expect(entered().purchaseOrderId ?? '').toBe('');
    expect(lines()).toEqual([['', '', '']]);
  });

  test('stays with its warehouse', () => {
    const { form, lines, entered } = openForm();
    form.choose({ warehouseId: 'pizza' });
    form.chooseOrder(FARM);
    form.changeLine(entered().lines[0]?.key ?? '', { quantity: '1' });
    form.choose({ userId: 'anna', warehouseId: 'pizza' });
    expect(entered().purchaseOrderId).toBe('farm-order');
    form.suggestWarehouse('sushi');
    expect(entered().warehouseId).toBe('pizza');

    form.choose({ warehouseId: 'sushi' });
    expect(entered().purchaseOrderId ?? '').toBe('');
    expect(lines()).toEqual([['chicken', '1', '']]);
  });
});

test('a line that is removed has not come, and it can be brought back', () => {
  const { form, entered, lines } = openForm();
  form.chooseOrder(FARM);
  expect(findNotCome(FARM, entered().lines)).toEqual([]);

  form.removeLine(entered().lines[1]?.key ?? '');
  expect(findNotCome(FARM, entered().lines).map(({ stockItemId }) => stockItemId)).toEqual(['egg']);
  form.returnLine('egg');

  expect(lines().map(([item]) => item)).toEqual(['chicken', 'oil', 'egg']);
  expect(findNotCome(FARM, entered().lines)).toEqual([]);
});

describe('somebody else receives the chosen order while the form is open', () => {
  const receiptOf = (documentId: string) => ({ documentId, happenedAt: '2026-12-24T07:42:00.000Z', userName: 'Пётр Лебедев' });
  const withReceipts = (...ids: string[]): Order => ({ ...FARM, receipts: ids.map(receiptOf) });
  const newOnes = (order: Order, entered: Parameters<typeof findNewReceipts>[1]) => findNewReceipts(order, entered).map(({ documentId }) => documentId);

  test('what was known when it was chosen does not count, everything after that does', () => {
    const { form, entered } = openForm();
    form.chooseOrder(withReceipts('first'));

    expect(newOnes(withReceipts('first'), entered())).toEqual([]);
    expect(newOnes(withReceipts('first', 'second'), entered())).toEqual(['second']);
  });

  test('a draft of the same order that is opened again still knows what was known then', () => {
    const { form, entered } = openForm();
    form.beginOrder(FARM);
    form.beginOrder(withReceipts('meanwhile'));

    expect(newOnes(withReceipts('meanwhile'), entered())).toEqual(['meanwhile']);
  });

  test('another order begins anew', () => {
    const { form, entered } = openForm();
    form.chooseOrder(FARM);
    form.chooseOrder(withReceipts('first'));
    expect(newOnes(withReceipts('first'), entered())).toEqual([]);
    form.chooseOrder(undefined);
    expect(entered().knownReceiptIds).toBeUndefined();
  });
});

describe('what is sent', () => {
  const fill = ({ form, entered }: ReturnType<typeof openForm>) => {
    form.choose({ userId: 'anna' });
    for (const { key } of entered().lines) form.changeLine(key, { stockItemId: 'chicken', quantity: '9,5', price: '360' });
  };

  test('names the order', async () => {
    const opened = openForm();
    opened.form.chooseOrder(orderOf('one', [{ item: 'chicken' }]));
    fill(opened);
    await opened.form.send();

    expect(opened.send.mock.lastCall?.[0].body).toMatchObject({ purchaseOrderId: 'one', lines: [{ quantity: '9.5', price: '360' }] });
  });

  test('does not even have the field without an order', async () => {
    const opened = openForm();
    opened.form.chooseOrder(orderOf('one', [{ item: 'chicken' }]));
    opened.form.chooseOrder(undefined);
    fill(opened);
    await opened.form.send();

    expect(opened.send.mock.lastCall?.[0].body).not.toHaveProperty('purchaseOrderId');
  });
});

describe('«Принять» beside an order', () => {
  test('opens an untouched form with the order and its warehouse', () => {
    const { form, entered } = openForm();
    form.choose({ userId: 'anna', warehouseId: 'sushi' });

    expect(form.beginOrder(FARM)).toBe(true);
    expect(entered()).toMatchObject({ userId: 'anna', warehouseId: 'pizza', purchaseOrderId: 'farm-order' });
    expect(form.getPostponedOrder()).toBeUndefined();
  });

  test('replaces another order for which nothing has been typed yet', () => {
    const { form, entered } = openForm();
    form.beginOrder(orderOf('other', [{ item: 'salt' }], 'sushi'));
    form.beginOrder(FARM);

    expect(entered()).toMatchObject({ warehouseId: 'pizza', purchaseOrderId: 'farm-order', lines: [{ stockItemId: 'chicken' }, {}, {}] });
  });

  test('begins with «Сейчас»: a moment that was chosen before was not meant for this order', () => {
    const { form, entered } = openForm();
    form.choose({ isEarlier: true, cameAt: '2026-12-26T21:46' });

    expect(form.beginOrder(FARM)).toBe(true);

    expect(entered().isEarlier ?? false).toBe(false);
    expect(entered().cameAt ?? '').toBe('');
  });

  test('goes on with a draft of the same order and its moment', () => {
    const { form, entered } = openForm();
    form.beginOrder(FARM);
    form.choose({ isEarlier: true, cameAt: '2026-12-26T21:46' });

    expect(form.beginOrder(FARM)).toBe(true);

    expect(entered()).toMatchObject({ isEarlier: true, cameAt: '2026-12-26T21:46' });
  });

  test('goes on with a draft of the same order', () => {
    const { form, entered } = openForm();
    form.beginOrder(FARM);
    form.changeLine(entered().lines[0]?.key ?? '', { quantity: '9' });
    const before = entered();

    expect(form.beginOrder(FARM)).toBe(true);
    expect(entered()).toEqual(before);
  });

  test('leaves another draft alone until the person decides', () => {
    const { form, entered, lines, type } = openForm();
    form.choose({ userId: 'anna', warehouseId: 'sushi' });
    type('garlic', '29', '');
    const before = entered();

    expect(form.beginOrder(FARM)).toBe(false);
    expect(entered()).toEqual(before);
    expect(form.getPostponedOrder()).toBe(FARM);
    form.beginPostponedOrder();

    expect(form.getPostponedOrder()).toBeUndefined();
    expect(entered()).toMatchObject({ userId: 'anna', warehouseId: 'pizza', purchaseOrderId: 'farm-order' });
    expect(lines()).toHaveLength(3);
  });

  test('is forgotten when the person leaves the page', async () => {
    const { form, type } = openForm();
    type('garlic', '29', '');
    form.beginOrder(FARM);
    const leave = form.open();
    leave();

    await vi.waitFor(() => expect(form.getPostponedOrder()).toBeUndefined());
  });

  test('changes nothing of a receipt whose fate is not known', async () => {
    const { form, entered, type } = openForm({ send: async () => ({ state: 'unknown', trouble: 'server-down' }) });
    type('chicken', '1', '1');
    await form.send();
    const before = entered();

    expect(form.beginOrder(FARM)).toBe(false);
    expect(entered()).toEqual(before);
  });
});
