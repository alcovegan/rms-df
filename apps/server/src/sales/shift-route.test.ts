import { afterEach, expect, test, vi } from 'vitest';

import { type App, buildApp } from '../app.ts';
import type { ShiftDetails, ShiftReader } from './shift-reader.ts';
import { AS_ANNA, createOnlyAnna } from '../users/test-support/signed-in.ts';

const ID = '019b7000-0000-7000-8000-000000000001';
const SHIFT: ShiftDetails = {
  id: ID,
  number: 242,
  accountingDay: '2026-12-22',
  openedAt: '2026-12-22T07:00:00.000Z',
  closedAt: null,
  receiptCount: 1,
  total: '4500',
  costing: { state: 'calculated', cost: '619.6551724138', foodCost: '13.8', revenueWithoutCost: '0' },
  pointOfSale: null,
  dishes: [{ dishCode: null, dishName: 'Чай', dish: null, quantity: '1', sum: '180', cost: null, foodCost: null, problem: 'unmatched' }],
  taken: [],
  versions: [{ version: 1, loadedAt: '2026-12-22T08:00:00.000Z', receiptCount: 1, total: '4500' }],
};

let app: App | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function ask(id: string, readShift: ShiftReader['readShift']) {
  app = await buildApp({ readDatabaseTime: async () => '2026-12-24T09:00:00.000Z', people: createOnlyAnna(), shift: { readShift } });
  const { statusCode, body } = await app.inject({ url: `/api/shifts/${id}`, headers: AS_ANNA });
  return [statusCode, JSON.parse(body) as unknown];
}

test('a shift comes with everything that is known about it', async () => {
  expect(await ask(ID, async () => SHIFT)).toEqual([200, SHIFT]);
});

test('a shift that nobody knows is not found, and what is no id is refused before anybody looks', async () => {
  expect(await ask(ID, async () => undefined)).toEqual([404, { error: 'not_found' }]);
  await app?.close();
  const readShift = vi.fn<ShiftReader['readShift']>();
  expect(await ask('242', readShift)).toEqual([400, { error: 'invalid_request' }]);
  expect(readShift).not.toHaveBeenCalled();
});

test('without a database it says so', async () => {
  expect(await ask(ID, () => Promise.reject(new Error('Connection terminated')))).toEqual([503, { error: 'database_unavailable' }]);
});
