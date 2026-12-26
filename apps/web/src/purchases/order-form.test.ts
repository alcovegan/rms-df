import { describe, expect, test, vi } from 'vitest';

import type { SuppliersReport } from './ask-suppliers.ts';
import { findPricesInForce } from './ask-suppliers.ts';
import { type EnteredOrder, findOrderMistakes, sumOfOrder } from './entered-order.ts';
import { createOrderForm, type OrderFormOptions } from './order-form.ts';
import { arePricesOutdated, findEarlierPrice } from './refused-prices.ts';

const TODAY = '2026-12-25';
/** The chicken at the given price and eggs that never change. The oil begins tomorrow. */
function reportWith(id: string, price: '350' | '365' = '350'): SuppliersReport {
  const about = { validFrom: '2026-01-01', validTo: null };
  return {
    today: TODAY,
    suppliers: [
      {
        id: 'farm',
        name: 'Ферма',
        prices: [
          { ...about, id, stockItemId: 'chicken', name: 'Куриное филе', unit: 'kg', price },
          { ...about, id: 'oil-1', stockItemId: 'oil', name: 'Масло', unit: 'l', price: '250', validFrom: '2026-12-26' },
          { ...about, id: 'egg-1', stockItemId: 'egg', name: 'Яйцо', unit: 'piece', price: '12' },
        ],
      },
      { id: 'silent', name: 'Рыбная лавка', prices: [] },
    ],
  };
}
const PRICES = findPricesInForce(reportWith('chicken-1'), 'farm');
const FRESH = findPricesInForce(reportWith('chicken-2', '365'), 'farm');
const CHOICES = { users: [{ id: 'anna', name: 'Анна', position: '' }], warehouses: [{ id: 'pizza', name: 'Склад', venueName: null }] };

function openForm(...outcomes: Awaited<ReturnType<OrderFormOptions['send']>>[]) {
  const send = vi.fn<OrderFormOptions['send']>().mockResolvedValue({ state: 'recorded', id: 'order' });
  for (const outcome of outcomes) send.mockResolvedValueOnce(outcome);
  let lastId = 0;
  const form = createOrderForm({ storage: undefined, storageKey: 'order', send, createId: () => `id-${(lastId += 1)}` });
  const fill = () => {
    form.choose({ userId: 'anna', warehouseId: 'pizza', supplierId: 'farm' });
    form.addLine();
    const [first, second] = form.getState().entered.lines;
    const [chicken, egg] = PRICES;
    if (chicken) form.chooseItem(first?.key ?? '', chicken);
    if (egg) form.chooseItem(second?.key ?? '', egg);
    form.changeLine(first?.key ?? '', { quantity: '9,50' });
    form.changeLine(second?.key ?? '', { quantity: '30' });
  };
  return { form, send, fill };
}

test('only what is in force today can be ordered', () => {
  expect(PRICES.map(({ stockItemId }) => stockItemId)).toEqual(['chicken', 'egg']);
  expect(findPricesInForce(reportWith('chicken-1'), 'silent')).toEqual([]);
});

test('an order names the prices that the person has seen', async () => {
  const { form, send, fill } = openForm();
  fill();
  await form.send({ prices: PRICES });

  expect(send.mock.lastCall?.[0]).toMatchObject({
    userId: 'anna',
    body: {
      supplierId: 'farm',
      warehouseId: 'pizza',
      lines: [{ stockItemId: 'chicken', quantity: '9.50', agreedPriceId: 'chicken-1' }, { stockItemId: 'egg', quantity: '30', agreedPriceId: 'egg-1' }],
    },
  });
});

test('the next order is empty and keeps the person and the warehouse', async () => {
  const { form, fill } = openForm();
  fill();
  await form.send({ prices: PRICES });
  form.startNext();

  expect(form.getState().entered).toMatchObject({ userId: 'anna', warehouseId: 'pizza', supplierId: '', lines: [{ stockItemId: '', quantity: '' }] });
});

test('the warehouse of the page of the stock is only suggested while nothing is written', () => {
  const { form } = openForm();
  form.suggestWarehouse('pizza');
  form.choose({ supplierId: 'farm' });
  form.suggestWarehouse('sushi');

  expect(form.getState().entered.warehouseId).toBe('pizza');
});

describe('a new price that comes by itself while the order is being written', () => {
  const CHANGED = { state: 'refused', refusal: 'agreed_price_changed' } as const;
  function begin(...outcomes: Parameters<typeof openForm>) {
    const opened = openForm(...outcomes);
    const { form } = opened;
    const line = () => form.getState().entered.lines[0];
    form.choose({ userId: 'anna', warehouseId: 'pizza' });
    form.chooseSupplier('farm', PRICES);
    form.changeLine(line()?.key ?? '', { quantity: '10' });
    const [chicken] = PRICES;
    if (chicken) form.chooseItem(line()?.key ?? '', chicken);
    return { ...opened, line };
  }
  const idsOf = (send: ReturnType<typeof openForm>['send']) => send.mock.calls.map(([{ body }]) => body.lines.map(({ agreedPriceId }) => agreedPriceId));

  test('the line tells both, and the first press sends the one that was seen', async () => {
    const { form, send, line } = begin(CHANGED);
    expect(findEarlierPrice(line(), PRICES[0])).toBeUndefined();
    expect(findEarlierPrice(line(), FRESH[0])).toBe('350');
    await form.send({ prices: FRESH });

    expect(idsOf(send)).toEqual([['chicken-1']]);
  });

  test('after the refusal the new one counts as seen, the notice stays, and one more press orders at it', async () => {
    const { form, send, line } = begin(CHANGED);
    await form.send({ prices: FRESH });
    form.takeNewPrices(FRESH);

    expect(form.getState().phase).toMatchObject({ name: 'editing', refusal: 'agreed_price_changed' });
    expect(findEarlierPrice(line(), FRESH[0]), 'still told').toBe('350');
    await form.send({ prices: FRESH });
    expect(idsOf(send)).toEqual([['chicken-1'], ['chicken-2']]);
  });

  test('a third price after that is not taken in silence either', async () => {
    const { form, send, line } = begin(CHANGED, CHANGED);
    await form.send({ prices: FRESH });
    form.takeNewPrices(FRESH);
    const third = findPricesInForce(reportWith('chicken-3', '350'), 'farm');
    form.takeNewPrices(third);

    expect(findEarlierPrice(line(), third[0])).toBe('365');
    await form.send({ prices: third });
    expect(idsOf(send)).toEqual([['chicken-1'], ['chicken-2']]);
  });

  test('without a refusal nothing is taken over', () => {
    const { form, line } = begin();
    form.takeNewPrices(FRESH);

    expect(line()?.seenPrice?.id).toBe('chicken-1');
  });

  test('choosing the item or the supplier again shows the price of now', () => {
    const { form, line } = begin();
    const [chicken] = FRESH;
    if (chicken) form.chooseItem(line()?.key ?? '', chicken);
    expect(line()?.seenPrice).toEqual({ id: 'chicken-2', price: '365' });
    form.chooseSupplier('silent', []);
    expect(line()).toMatchObject({ stockItemId: 'chicken', quantity: '10' });
    expect(line()?.seenPrice).toBeUndefined();
  });
});

describe('a price that has changed since the page has shown it', () => {
  const CHANGED = { state: 'refused', refusal: 'agreed_price_changed' } as const;

  test('the page waits for the new one and then tells the earlier one', async () => {
    const { form, fill } = openForm(CHANGED);
    fill();
    expect(arePricesOutdated(reportWith('chicken-1'), form.getRefusedPrices())).toBe(false);
    await form.send({ prices: PRICES });

    const refused = form.getRefusedPrices();
    const fresh = reportWith('chicken-2', '365');
    expect(arePricesOutdated(reportWith('chicken-1'), refused)).toBe(true);
    expect(arePricesOutdated(fresh, refused), 'one of the two is another one').toBe(false);
    form.takeNewPrices(findPricesInForce(fresh, 'farm'));
    const [chicken, egg] = findPricesInForce(fresh, 'farm');
    const [ofChicken, ofEgg] = form.getState().entered.lines;
    expect(findEarlierPrice(ofChicken, chicken)).toBe('350');
    expect(findEarlierPrice(ofEgg, egg), 'still the same').toBeUndefined();
    expect(form.getState().entered.lines).toMatchObject([{ quantity: '9,50' }, { quantity: '30' }]);
  });

  test('is told also if the page was loaded again before the answer', async () => {
    const values = new Map<string, string>();
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value), removeItem: (key: string) => void values.delete(key) };
    const open = (send: OrderFormOptions['send']) => createOrderForm({ storage, storageKey: 'order', send, createId: () => 'id' });
    const first = open(async () => ({ state: 'unknown', trouble: 'server-down' }));
    first.choose({ userId: 'anna', warehouseId: 'pizza', supplierId: 'farm' });
    first.changeLine('id', { quantity: '1' });
    const [seen] = PRICES;
    if (seen) first.chooseItem('id', seen);
    await first.send({ prices: PRICES });
    const again = open(async () => CHANGED);
    await again.send({ prices: [] });

    const refused = again.getRefusedPrices();
    const fresh = reportWith('chicken-2', '365');
    expect(arePricesOutdated(reportWith('chicken-1'), refused)).toBe(true);
    expect(arePricesOutdated(fresh, refused)).toBe(false);
    expect(findEarlierPrice(again.getState().entered.lines[0], findPricesInForce(fresh, 'farm')[0])).toBe('350');
  });

  test('is forgotten with the next sending', async () => {
    const { form, fill } = openForm(CHANGED);
    fill();
    await form.send({ prices: PRICES });
    await form.send({ prices: findPricesInForce(reportWith('chicken-2', '365'), 'farm') });

    expect(form.getRefusedPrices()).toBeUndefined();
  });

  test('another refusal says nothing about the prices', async () => {
    const { form, fill } = openForm({ state: 'refused', refusal: 'not_found' });
    fill();
    await form.send({ prices: PRICES });

    expect(form.getRefusedPrices()).toBeUndefined();
  });
});

describe('mistakes', () => {
  const line = (stockItemId: string, quantity: string) => ({ key: stockItemId, stockItemId, quantity });
  const entered = (changes: Partial<EnteredOrder> = {}): EnteredOrder => ({ userId: 'anna', warehouseId: 'pizza', supplierId: 'farm', lines: [line('chicken', '10')], ...changes });
  const find = (order: EnteredOrder) => findOrderMistakes(order, CHOICES, reportWith('chicken-1').suppliers, PRICES);

  test('an order without mistakes', () => {
    expect(find(entered())).toMatchObject({ lines: [{}], count: 0 });
  });

  test('nothing is filled in', () => {
    expect(find({ userId: '', warehouseId: '', supplierId: '', lines: [line('', '')] })).toMatchObject({
      isUserMissing: true,
      isWarehouseMissing: true,
      isSupplierMissing: true,
      lines: [{ stockItemId: 'missing', quantity: 'missing' }],
      count: 5,
    });
  });

  test('one item twice, and an item without a price of today', () => {
    expect(find(entered({ lines: [line('chicken', '1'), line('chicken', '2'), line('oil', '0')] })).lines).toEqual([
      {},
      { stockItemId: 'repeated' },
      { stockItemId: 'noPrice', quantity: 'zero' },
    ]);
  });

  test('the sum counts what can be counted already, exactly', () => {
    expect(sumOfOrder([line('chicken', '9,501'), line('egg', '30'), line('oil', '1'), line('egg', '1,')], PRICES).toString()).toBe('3685.35');
  });
});
