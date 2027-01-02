import { expect, test } from 'vitest';

import { askJournal } from './journal/ask-journal.ts';
import { createJournalList } from './journal/journal-list.ts';
import { askDishes } from './recipes/ask-dishes.ts';
import { askShift } from './shifts/ask-shift.ts';
import { sendDocument } from './stock/send-document.ts';
import { askToDealWith } from './to-deal-with/ask-to-deal-with.ts';

/** What the server leaves out for somebody whose role does not open it, the page must do without. */
const answer = (body: unknown): typeof fetch => async () => Response.json(body);
const ID = '0190aaaa-0000-7000-8000-000000000001';
const AT = '2026-12-31T09:00:00.000Z';

test('a shift without costs', async () => {
  const shift = { id: ID, number: 7, accountingDay: '2026-12-30', openedAt: AT, closedAt: AT, receiptCount: 1, total: '450', pointOfSale: null, versions: [] };
  const dishes = [{ dishCode: '1', dishName: 'Борщ', quantity: '1', sum: '450' }];
  const taken = [{ stockItemId: ID, name: 'Свёкла', unit: 'kg', quantity: '0.2' }];
  expect(await askShift(answer({ ...shift, dishes, taken }), ID)).toMatchObject({ state: 'answered', data: { dishes: [{ sum: '450' }] } });
});

test('dishes without prices and without recipes', async () => {
  const dishes = [{ id: ID, name: 'Борщ', brandName: 'Самовар' }];
  const found = await askDishes(answer({ today: '2026-12-31', dishes }));
  expect(found).toMatchObject({ state: 'answered', data: { dishes: [{ name: 'Борщ', recipes: [] }] } });
});

test('nothing dearer and nothing below zero', async () => {
  expect(await askToDealWith(answer({ unknownDishes: [] }))).toMatchObject({ state: 'answered', data: { priceRises: [], belowZero: [] } });
});

test('a receipt that is recorded without a word about the stock', async () => {
  const sent = { userId: ID, body: { id: ID, warehouseId: ID, happenedAt: AT, lines: [] } };
  expect(await sendDocument(answer({ id: ID }), 'goods_receipt', sent)).toEqual({ state: 'recorded' });
});

const ENTRY = { id: '1', at: AT, userName: 'Вера', action: 'role_changed', userId: ID, name: 'Дарья', lines: [] };

test('a changed role in the journal', async () => {
  const now = { role: 'manager', wholeGroup: false, cityNames: ['Лесногорье'], venueNames: ['Самовар'] };
  const found = await askJournal(answer({ entries: [{ ...ENTRY, earlier: null, now }], hasOlder: false }));
  expect(found).toMatchObject({ data: { entries: [{ earlier: null, now: { role: 'manager', placeNames: ['Лесногорье', 'Самовар'] } }] } });
});

test('older entries that were asked for with the role of before do not come into the list of the new one', async () => {
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof askJournal>>>();
  const list = createJournalList(() => pending.promise);
  const first = await askJournal(answer({ entries: [{ ...ENTRY, earlier: null, now: null }], hasOlder: true }));
  const part = first.state === 'answered' ? first.data : { entries: [], hasOlder: false };
  list.takeLatest(part);
  const asking = list.showOlder();
  list.forget();
  list.takeLatest(part);
  pending.resolve({ state: 'answered', data: { entries: [...part.entries], hasOlder: false } });
  await asking;
  expect(list.getState()).toEqual({ part, older: 'answered' });
});
