import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { createDefaultShifts, MENU } from './default-shifts.ts';
import { closeTimeOf, spreadOverShift } from './shifts.ts';
import { type Visitor, visitTill } from './test-support/visitor.ts';

const LIST = '/resto/api/v2/cashshifts/list?openDateFrom=2026-12-01&openDateTo=2026-12-31&status=ANY';
const DEFAULT_POINT_OF_SALE = '1b17ee6b-c499-4916-9347-fe854d3067b4';
/** In Moscow it is already the 25th. */
const NOW = new Date('2026-12-24T21:30:15.120Z');

const TEA = { dishCode: '00105', dishName: 'Чай', quantity: '1', sum: '180' };
const YESTERDAY = {
  number: 241,
  accountingDay: '2026-12-24',
  openedAt: '2026-12-24T10:00:00',
  closedAt: '2026-12-24T23:00:00',
  receipts: [
    { number: 1, closedAt: '2026-12-24T12:05:24.618', lines: [TEA] },
    { number: 2, lines: [TEA] },
  ],
};

let visitor: Visitor;
let token: string;

beforeEach(async () => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  visitor = await visitTill();
  token = await visitor.takePlace();
});
afterEach(() => {
  visitor.leave();
  vi.useRealTimers();
});

type Row = Readonly<Record<string, unknown>>;
const list = async () => JSON.parse((await visitor.ask('GET', LIST, { token })).text) as Row[];

async function report() {
  const json = {
    reportType: 'SALES',
    groupByRowFields: ['SessionNum', 'OrderNum', 'CloseTime'],
    aggregateFields: ['DishDiscountSumInt'],
    filters: { 'OpenDate.Typed': { filterType: 'DateRange', periodType: 'CUSTOM', from: '2026-12-20', to: '2026-12-31' } },
  };
  const { text } = await visitor.ask('POST', '/resto/api/v2/reports/olap', { token, json });
  return (JSON.parse(text) as { data: Row[] }).data.map((row) => [row['SessionNum'], row['OrderNum'], row['CloseTime'], row['DishDiscountSumInt']]);
}
const sell = (json: unknown) => visitor.ask('POST', '/training/sales', { json });

describe('when a receipt was paid', () => {
  test('as it says itself, otherwise when the shift was closed', async () => {
    await visitor.putShifts(YESTERDAY);

    expect(await report()).toEqual([
      [241, 1, '2026-12-24T12:05:24.618', 180],
      [241, 2, '2026-12-24T23:00:00', 180],
    ]);
  });

  test('in an open shift when it was put into the till, by the clock of the till', async () => {
    await visitor.putShifts({ ...YESTERDAY, closedAt: null });
    vi.setSystemTime(NOW.getTime() + 60_000);

    expect((await report())[1]).toEqual([241, 2, '2026-12-25T00:30:15.120', 180]);
  });

  test('the receipts of the default shift one after the other', () => {
    const [shift] = createDefaultShifts(NOW).map(spreadOverShift);
    if (!shift) throw new Error('The till starts with a shift');
    const times = shift.receipts.map((receipt) => closeTimeOf(shift, receipt));

    expect(new Set(times).size).toBe(12);
    expect(times).toEqual(times.toSorted());
    expect([(times[0] ?? '') > shift.openedAt, (times.at(-1) ?? '') < (shift.closedAt ?? '')]).toEqual([true, true]);
  });
});

test('a shift names its point of sale, and the usual one if none is given', async () => {
  const pointOfSale = '7d2f1c55-90ab-4a57-8f0e-2b5f3f1d9e10';
  await visitor.putShifts(YESTERDAY, { ...YESTERDAY, number: 242, pointOfSale });

  expect((await list()).map((row) => row['pointOfSale'])).toEqual([DEFAULT_POINT_OF_SALE, pointOfSale]);
});

test.each([
  ['a time with a zone', { receipts: [{ number: 1, closedAt: '2026-12-24T10:00:00Z', lines: [] }] }, 'closedAt'],
  ['a name in place of a UUID', { pointOfSale: 'Касса на Речной' }, 'pointOfSale'],
])('%s is refused by its name', async (_what, change, name) => {
  const { status, text } = await visitor.ask('PUT', '/training/shifts', { json: { shifts: [{ ...YESTERDAY, ...change }] } });

  expect(status).toBe(400);
  expect(text).toContain(name);
});

describe('a sale of now', () => {
  test('opens a shift of today with the next number, and the next sale joins it', async () => {
    await visitor.putShifts(YESTERDAY, { ...YESTERDAY, number: 250, closedAt: null });

    const { status, text } = await sell({ ...TEA, quantity: '2', sum: '360' });
    vi.setSystemTime(NOW.getTime() + 60_000);
    await sell(TEA);

    expect(status).toBe(200);
    expect(JSON.parse(text)).toEqual({ shift: { number: 251, accountingDay: '2026-12-25' }, receipt: { number: 1 } });
    expect((await list()).at(-1)).toMatchObject({ sessionNumber: 251, openDate: '2026-12-25T00:30:15.120', closeDate: null });
    expect((await report()).filter(([shift]) => shift === 251)).toEqual([
      [251, 1, '2026-12-25T00:30:15.120', 360],
      [251, 2, '2026-12-25T00:31:15.120', 180],
    ]);
  });

  test('ends together with its shift, and the receipts stay as they were', async () => {
    await sell(TEA);
    const before = await report();
    vi.setSystemTime(NOW.getTime() + 60_000);

    const { status, text } = await visitor.ask('POST', '/training/close-shift');

    expect([status, JSON.parse(text)]).toEqual([200, { shift: { number: 1, accountingDay: '2026-12-25' } }]);
    expect(await list()).toMatchObject([{ sessionNumber: 1, closeDate: '2026-12-25T00:31:15.120', sessionStatus: 'UNACCEPTED' }]);
    expect(await report()).toEqual(before);
  });

  test('cannot be closed if nothing is open today', async () => {
    await visitor.putShifts({ ...YESTERDAY, closedAt: null });

    expect((await visitor.ask('POST', '/training/close-shift')).status).toBe(409);
  });

  test.each([{}, { ...TEA, quantity: 2 }, { ...TEA, sum: 'много' }, []])('%j is refused', async (body) => {
    expect((await sell(body)).status).toBe(400);
    expect(await list()).toEqual([]);
  });
});

test('the menu tells what the till sells', async () => {
  const { text } = await visitor.ask('GET', '/training/menu');

  expect(JSON.parse(text)).toEqual({ dishes: MENU });
  expect(MENU).toContainEqual({ code: '00012', name: 'Салат «Цезарь»', price: 450 });
});
