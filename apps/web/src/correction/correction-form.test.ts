import { describe, expect, test, vi } from 'vitest';

import type { PricedDocument } from './ask-document.ts';
import { createCorrectionForm, type CorrectionFormOptions } from './correction-form.ts';
import { findCorrectionMistakes, isBegunEarlier, shownPrice } from './entered-correction.ts';

const USERS = { users: [{ id: 'anna', name: 'Анна Волкова', position: 'управляющий' }] };

function documentOf(version: number, ...prices: PricedDocument['lines'][number]['price'][]): PricedDocument {
  return {
    id: 'receipt',
    kind: 'goods_receipt',
    version,
    warehouseName: 'Склад пиццы на Речной',
    happenedAt: '2026-12-24T09:00:00.000Z',
    userName: 'Анна Волкова',
    lines: prices.map((price, index) => ({ lineNumber: index + 1, name: `Товар ${index + 1}`, unit: 'kg', quantity: '1', price })),
  };
}
const FIRST = documentOf(1, '250', '12.5');
/** Somebody else has corrected both lines. */
const SECOND = documentOf(2, '255.75', '13.25');

function openForm(outcome: Awaited<ReturnType<CorrectionFormOptions['send']>> = { state: 'recorded', items: [] }) {
  const send = vi.fn<CorrectionFormOptions['send']>().mockResolvedValue(outcome);
  const form = createCorrectionForm({ storage: undefined, storageKey: 'correction', send, createId: () => 'id' });
  form.chooseUser('anna');
  const entered = () => form.getState().entered;
  const shown = (document: PricedDocument) => document.lines.map((line) => shownPrice(entered(), line));
  return { form, send, entered, shown };
}

test('the fields begin with the prices of the document, kopecks only if there are any', () => {
  expect(openForm().shown(FIRST)).toEqual(['250', '12,50']);
});

test('only the prices that are different are sent, with the version that the person sees', async () => {
  const { form, send } = openForm();
  form.changePrice(1, '261,5', FIRST);
  form.changePrice(2, '12,5', FIRST);

  await form.send({ document: FIRST });

  expect(send.mock.lastCall?.[0]).toEqual({ userId: 'anna', kind: 'goods_receipt', body: { id: 'id', version: 1, prices: [{ lineNumber: 1, price: '261.5' }] } });
});

test('after a correction of somebody else the entered price stays, and the other lines follow the document', async () => {
  const { form, send, entered, shown } = openForm({ state: 'refused', refusal: 'changed_meanwhile' });
  form.changePrice(1, '261,5', FIRST);
  expect(isBegunEarlier(entered(), FIRST)).toBe(false);
  await form.send({ document: FIRST });

  expect(shown(SECOND)).toEqual(['261,5', '13,25']);
  expect(isBegunEarlier(entered(), SECOND), 'the page has to say so').toBe(true);
  await form.send({ document: SECOND });
  expect(send.mock.lastCall?.[0].body).toMatchObject({ version: 2, prices: [{ lineNumber: 1, price: '261.5' }] });
});

describe('mistakes of a correction', () => {
  const find = (...prices: [number, string][]) => {
    const { form, entered } = openForm();
    for (const [line, price] of prices) form.changePrice(line, price, FIRST);
    return findCorrectionMistakes(entered(), FIRST, USERS);
  };

  test('nothing has changed, also if it is written in another way', () => {
    expect(find()).toMatchObject({ isUnchanged: true, count: 1 });
    expect(find([1, '250,00'], [2, '12.50'])).toMatchObject({ isUnchanged: true, count: 1 });
  });

  test('a wrong price is named and not taken for no change', () => {
    expect(find([1, '250,005'])).toMatchObject({ prices: new Map([[1, 'too_many_places']]), isUnchanged: false, count: 1 });
  });

  test('a price may become 0', () => {
    expect(find([1, '0'])).toMatchObject({ isUnchanged: false, count: 0 });
  });
});
