import { expect, test } from 'vitest';

import { askShifts, type ShiftsReport } from './ask-shifts.ts';

const REPORT: ShiftsReport = {
  exchange: { state: 'ok', lastSuccessAt: '2026-12-24T09:00:00.000Z', nextAttemptAt: '2026-12-24T09:05:00.000Z' },
  shifts: [
    {
      id: '019b7000-0000-7000-8000-000000000001',
      number: 583,
      accountingDay: null,
      openedAt: '2026-12-22T07:00:00.000Z',
      closedAt: null,
      receiptCount: 0,
      total: '0',
    },
  ],
};

function answering(body: unknown, status = 200): typeof fetch {
  return async () => Response.json(body, { status });
}

test('the shifts and the state of the exchange', async () => {
  expect(await askShifts(answering(REPORT))).toEqual({ state: 'answered', data: REPORT });
});

test('RMS that could not save the shifts is an answer too', async () => {
  const report = { ...REPORT, exchange: { ...REPORT.exchange, state: 'not_saved' } };

  expect(await askShifts(answering(report))).toMatchObject({ state: 'answered' });
});

test('the server says that the database is unavailable', async () => {
  expect(await askShifts(answering({ error: 'database_unavailable' }, 503))).toEqual({ state: 'database-down' });
});

test.each([
  ['a sum as a number', { ...REPORT, shifts: [{ ...REPORT.shifts[0], total: 84_500 }] }],
  ['an unknown state', { ...REPORT, exchange: { ...REPORT.exchange, state: 'asleep' } }],
  ['no shifts', { exchange: REPORT.exchange }],
])('%s is no answer of our server', async (_what, body) => {
  expect(await askShifts(answering(body))).toEqual({ state: 'server-down' });
});
