import { afterEach, beforeEach, expect, test } from 'vitest';

import { type Visitor, visitTill } from './test-support/visitor.ts';

const LIST = '/resto/api/v2/cashshifts/list?openDateFrom=2026-12-18&openDateTo=2026-12-18&status=ANY';

let visitor: Visitor;

beforeEach(async () => {
  visitor = await visitTill();
});
afterEach(() => visitor.leave());

interface Entry {
  readonly method: string;
  readonly path: string;
  readonly status: number;
  readonly startedAt: number;
  readonly finishedAt: number;
}
const readJournal = async () => JSON.parse((await visitor.ask('GET', '/training/requests')).text) as Entry[];

test('the journal names the requests to iiko, not those of the teacher, and can be emptied', async () => {
  const token = await visitor.takePlace();
  await visitor.ask('GET', LIST, { token });
  await visitor.ask('GET', '/resto/api/nothing');

  const journal = await readJournal();

  expect(journal.map(({ method, path, status }) => [method, path, status])).toEqual([
    ['POST', '/resto/api/auth', 200],
    ['GET', LIST, 200],
    ['GET', '/resto/api/nothing', 404],
  ]);
  for (const { startedAt, finishedAt } of journal) expect(finishedAt).toBeGreaterThanOrEqual(startedAt);
  expect((await visitor.ask('DELETE', '/training/requests')).status).toBe(204);
  expect(await readJournal()).toEqual([]);
});

test('requests for data are answered one after another, a logout does not wait for them', async () => {
  const token = await visitor.takePlace();
  await visitor.configure({ responseDelayMs: 100 });
  await visitor.ask('DELETE', '/training/requests');
  const startedAt = performance.now();

  await Promise.all([visitor.ask('GET', LIST, { token }), visitor.ask('GET', LIST, { token })]);

  expect(performance.now() - startedAt).toBeGreaterThanOrEqual(190);
  const [first, second] = await readJournal();
  expect(second?.startedAt).toBeLessThan(first?.finishedAt ?? 0);
  expect((second?.finishedAt ?? 0) - (first?.finishedAt ?? 0)).toBeGreaterThanOrEqual(90);

  const waiting = visitor.ask('GET', LIST, { token });
  await visitor.ask('POST', '/resto/api/logout', { token });
  const logout = (await readJournal()).find(({ path }) => path === '/resto/api/logout');
  expect((logout?.finishedAt ?? 0) - (logout?.startedAt ?? 0)).toBeLessThan(90);
  await waiting;
});

const SHIFT = {
  number: 1,
  accountingDay: '2026-12-18',
  openedAt: '2026-12-18T10:00:00',
  closedAt: null,
  receipts: [{ number: null, lines: [{ dishCode: '1', dishName: 'Чай', quantity: '1', sum: '90' }] }],
};
const withLine = (change: object) => ({ ...SHIFT, receipts: [{ number: 1, lines: [{ ...SHIFT.receipts[0]?.lines[0], ...change }] }] });

test.each([
  ['a sum as a number', withLine({ sum: 90 }), 'sum'],
  ['a quantity that is not decimal', withLine({ quantity: '1e3' }), 'quantity'],
  ['a time with a zone', { ...SHIFT, openedAt: '2026-12-18T10:00:00Z' }, 'openedAt'],
  ['a day that does not exist', { ...SHIFT, accountingDay: '2026-02-30' }, 'accountingDay'],
  ['a fractional number', { ...SHIFT, number: 1.5 }, 'number'],
  ['no receipts', { ...SHIFT, receipts: undefined }, 'receipts'],
])('%s is refused by its name, and nothing changes', async (_what, shift, name) => {
  await visitor.putShifts(SHIFT);

  const { status, text } = await visitor.ask('PUT', '/training/shifts', { json: { shifts: [shift] } });

  expect(status).toBe(400);
  expect(text).toContain(name);
  const token = await visitor.takePlace();
  expect(JSON.parse((await visitor.ask('GET', LIST, { token })).text)).toHaveLength(1);
});

test('the same shift twice is refused: they would share one id', async () => {
  expect((await visitor.ask('PUT', '/training/shifts', { json: { shifts: [SHIFT, SHIFT] } })).status).toBe(400);
});

test.each([{ licensePlaces: -1 }, { responseDelayMs: '5' }, { places: 2 }, []])('settings %j are refused', async (settings) => {
  expect((await visitor.ask('PUT', '/training/settings', { json: settings })).status).toBe(400);
});

test('settings that are not named stay as they are', async () => {
  await visitor.configure({ licensePlaces: 2 });
  await visitor.configure({ responseDelayMs: 0 });

  await visitor.takePlace();
  await expect(visitor.takePlace()).resolves.toMatch(/./);
  await expect(visitor.takePlace()).rejects.toThrow(/403/);
});
