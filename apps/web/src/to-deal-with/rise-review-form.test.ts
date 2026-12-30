import { expect, test, vi } from 'vitest';

import type { ReviewFormOptions } from '../reviews/review-form.ts';
import { createRiseReviewForm, type RiseReviewBody } from './rise-review-form.ts';
import { riseOf } from './test-support/to-deal-with.ts';

const chicken = riseOf({ price: '123.3333333333' });
const salt = riseOf({ stockItemId: 'salt' });

function create() {
  const send = vi.fn<ReviewFormOptions<RiseReviewBody>['send']>(async ({ body }) => ({ state: 'recorded', id: body.id }));
  const form = createRiseReviewForm({ storage: undefined, send, createId: () => 'id' });
  form.chooseUser('olga');
  form.setChosen([chicken, salt], true);
  return { form, send };
}
const chosenItems = ({ form }: ReturnType<typeof create>) => form.getState().entered.chosen.map(({ key }) => key);

test('sends the price exactly as the server has told it, and nothing that only the page knows', async () => {
  const { form, send } = create();
  await form.send([chicken]);
  expect(send).toHaveBeenCalledExactlyOnceWith({ userId: 'olga', body: { id: 'id', priceRises: [{ warehouseId: 'warehouse', stockItemId: 'chicken', lastReceiptId: 'receipt', price: '123.3333333333' }] } });
});

test.each([
  ['another price of the same receipt', { price: '130' }, true],
  ['another receipt at the same price', { lastReceiptId: 'another' }, true],
  ['only the extra cost, by an earlier receipt', { extraCost: '9000', receipts: 4 }, false],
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
