import { describe, expect, test, vi } from 'vitest';

import type { Choices } from '../stock/ask-stock.ts';
import { type EnteredPrice, findPriceMistakes } from './entered-price.ts';
import { createPriceForm, type PriceFormOptions } from './price-form.ts';

const TODAY = '2026-12-25';
const CHOICES: Pick<Choices, 'users' | 'stockItems'> = {
  users: [{ id: 'olga', name: 'Ольга Соколова', position: 'владелец' }],
  stockItems: [{ id: 'chicken', name: 'Куриное филе', unit: 'kg', kind: 'goods' }, { id: 'sauce', name: 'Соус', unit: 'kg', kind: 'preparation' }],
};
const ENTERED: EnteredPrice = { userId: 'olga', supplierId: 'farm', stockItemId: 'chicken', price: '350,5', validFrom: null, validTo: '' };

function openForm() {
  const send = vi.fn<PriceFormOptions['send']>().mockResolvedValue({ state: 'recorded', id: 'price' });
  const form = createPriceForm({ owner: 'olga', storage: undefined, storageKey: 'price', send, createId: () => 'id' });
  form.choose(ENTERED);
  return { form, send };
}

test('without a touch of the days it begins today and has no end', async () => {
  const { form, send } = openForm();
  await form.send({ today: TODAY });

  expect(send.mock.lastCall?.[0]).toEqual({
    userId: 'olga',
    body: { id: 'id', supplierId: 'farm', stockItemId: 'chicken', price: '350.5', validFrom: TODAY, validTo: null },
  });
});

test('after a price the person and the supplier stay', async () => {
  const { form } = openForm();
  await form.send({ today: TODAY });
  form.startNext();

  expect(form.getState().entered).toEqual({ userId: 'olga', supplierId: 'farm', stockItemId: '', price: '', validFrom: null, validTo: '' });
});

test('half a last day is not the same as none', () => {
  const find = (isEndIncomplete: boolean) => findPriceMistakes(ENTERED, CHOICES, [{ id: 'farm' }], TODAY, isEndIncomplete);

  expect(find(false).count).toBe(0);
  expect(find(true)).toMatchObject({ validTo: 'day', count: 1 });
});

describe('mistakes', () => {
  const find = (changes: Partial<EnteredPrice>) => findPriceMistakes({ ...ENTERED, ...changes }, CHOICES, [{ id: 'farm' }], TODAY);

  test.each<[string, Partial<EnteredPrice>]>([
    ['nothing is wrong', {}],
    ['a price for one day', { validFrom: '2026-02-02', validTo: '2026-02-02' }],
    ['a price of the past', { validFrom: '2026-01-01', validTo: '2026-02-01' }],
    ['until today', { validTo: TODAY }],
  ])('%s', (_what, changes) => {
    expect(find(changes).count).toBe(0);
  });

  test.each<[string, Partial<EnteredPrice>, object]>([
    ['for nothing', { price: '0' }, { price: 'zero' }],
    ['a preparation is not bought', { stockItemId: 'sauce' }, { isItemMissing: true }],
    ['a day that is not complete', { validFrom: '' }, { validFrom: 'day' }],
    ['a year of the Romans', { validFrom: '0202-01-01' }, { validFrom: 'oldDay' }],
    ['the last day before the first one', { validFrom: '2026-02-02', validTo: '2026-02-01' }, { validTo: 'beforeFirst' }],
    ['the last day before today, and it begins today', { validTo: '2026-12-24' }, { validTo: 'beforeFirst' }],
  ])('%s', (_what, changes, expected) => {
    expect(find(changes)).toMatchObject({ ...expected, count: 1 });
  });
});
