import { expect, test, vi } from 'vitest';

import type { TextStorage } from '../lib/storage.ts';
import type { ReviewFormOptions } from '../reviews/review-form.ts';
import { createRiseReviewForm, type RiseReviewBody } from './rise-review-form.ts';
import { riseOf } from './test-support/to-deal-with.ts';

const chicken = riseOf({ price: '123.3333333333' });
const salt = riseOf({ stockItemId: 'salt' });

function create() {
  const send = vi.fn<ReviewFormOptions<RiseReviewBody>['send']>(async ({ body }) => ({ state: 'recorded', id: body.id }));
  const form = createRiseReviewForm({ owner: 'olga', storage: undefined, send, createId: () => 'id' });
  form.setChosen([chicken, salt], true);
  return { form, send };
}
const chosenItems = ({ form }: ReturnType<typeof create>) => form.getState().entered.chosen.map(({ key }) => key);

test('sends the price exactly as the server has told it, and nothing that only the page knows', async () => {
  const { form, send } = create();
  await form.send([chicken]);
  expect(send).toHaveBeenCalledExactlyOnceWith({ userId: 'olga', body: { id: 'id', priceRises: [{ warehouseId: 'warehouse', stockItemId: 'chicken', lastReceiptId: 'receipt', price: '123.3333333333', extraCost: '1748' }] } });
});

test.each([
  ['another price of the same receipt', { price: '130' }, true],
  ['another receipt at the same price', { lastReceiptId: 'another' }, true],
  ['another sum, by a receipt between that came late', { extraCost: '86700', receipts: 4 }, true],
  ['another price from before, by a correction', { earlierPrice: '50' }, true],
  ['another name', { name: 'Филе' }, false],
] as const)('%s', (_what, changes, isLost) => {
  const created = create();
  created.form.follow([{ ...chicken, ...changes }, salt]);
  expect(chosenItems(created)).toEqual(isLost ? ['warehouse/salt'] : ['warehouse/chicken', 'warehouse/salt']);
  expect(created.form.getState().entered.changed).toEqual(isLost ? ['warehouse/chicken'] : []);
});

test('one that is not open any more is neither chosen nor marked', () => {
  const created = create();
  created.form.follow([salt]);
  expect(created.form.getState().entered).toMatchObject({ chosen: [{ key: 'warehouse/salt' }], changed: [] });
});

/** A draft as the page has kept it before it remembered the sum. */
function keptBefore(sent?: object): TextStorage {
  const old = { warehouseId: 'warehouse', stockItemId: 'chicken', lastReceiptId: 'receipt', price: '386' };
  const entered = { userId: 'olga', chosen: [{ lastReceiptId: 'receipt', price: '386', key: 'warehouse/chicken' }], changed: [] };
  const texts = new Map([['rms:draft:price_rise_review', JSON.stringify({ id: 'old', entered, ...(sent && { sent: { userId: 'olga', body: { id: 'old', priceRises: [old] } } }) })]]);
  return { getItem: (key) => texts.get(key) ?? null, setItem: (key, text) => void texts.set(key, text), removeItem: (key) => void texts.delete(key) };
}

test('a draft from before the sum was remembered: nothing is chosen', () => {
  const form = createRiseReviewForm({ owner: 'olga', storage: keptBefore(), send: vi.fn<ReviewFormOptions<RiseReviewBody>['send']>(), createId: () => 'id' });
  expect(form.getState()).toMatchObject({ entered: { chosen: [], changed: [] }, phase: { name: 'editing' } });
});

test('a review of then whose fate is not known is repeated as it was', async () => {
  const send = vi.fn<ReviewFormOptions<RiseReviewBody>['send']>(async ({ body }) => ({ state: 'recorded', id: body.id }));
  const form = createRiseReviewForm({ owner: 'olga', storage: keptBefore({}), send, createId: () => 'id' });
  expect(form.getState().phase.name).toBe('unknown');
  await form.send([]);
  expect(send).toHaveBeenCalledExactlyOnceWith({ userId: 'olga', body: { id: 'old', priceRises: [{ warehouseId: 'warehouse', stockItemId: 'chicken', lastReceiptId: 'receipt', price: '386' }] } });
});
