import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import type { TillAnswer } from '../till/till.ts';
import { createIikoTill } from './iiko-till.ts';
import { type Call, isLineReport, json, LIST, RecordedIiko, REPORT } from './test-support/recorded-iiko.ts';

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-25T06:00:00Z') });
});
afterEach(() => {
  vi.useRealTimers();
});

const DAY = '2026-12-24';
const DAY_MS = 86_400_000;
const POINT_OF_SALE = '1B17EE6B-c499-4916-9347-fe854d3067b4';

/** `[number, time of payment, sum]` of a report by receipt. */
type Receipt = readonly [number: number | null, closeTime: string | null, sum: number, receipts?: number];
/** `[number, dish, sum]` of the report by dish. */
type Line = readonly [number: number | null, dish: string, sum: number];

const about = (day: string, number: number | null, sum: number) => ({ 'OpenDate.Typed': day, SessionNum: 7, OrderNum: number, DishAmountInt: 1, DishDiscountSumInt: sum });

function iikoWith(receipts: readonly Receipt[], lines: readonly Line[], shift: object = {}, day = DAY): RecordedIiko {
  const listed = [{ id: '1c81b65a-1b8a-428f-8a74-2c994a928a86', sessionNumber: 7, openDate: `${DAY}T10:00:00`, closeDate: `${DAY}T23:00:00`, pointOfSale: POINT_OF_SALE, ...shift }];
  // Every row has the quantity 1, so the quantities agree only if they are told so.
  const perReceipt = receipts.map(([number, closeTime, sum, count = 1]) => ({ ...about(day, number, sum), CloseTime: closeTime, UniqOrderId: count, DishAmountInt: count }));
  const perLine = lines.map(([number, dish, sum]) => ({ ...about(day, number, sum), DishCode: dish, DishName: dish }));
  return new RecordedIiko({
    [LIST]: () => json(JSON.stringify(listed)),
    [REPORT]: (call: Call) => json(JSON.stringify({ data: isLineReport(call) ? perLine : perReceipt, summary: [] })),
  });
}

function read(iiko: RecordedIiko, timeZone = 'Europe/Moscow'): Promise<TillAnswer> {
  const till = createIikoTill({ url: 'https://iiko.example', login: 'exchange', password: 'secret', timeZone, request: iiko.request, onPlaceLost: () => {} });
  return till.readShifts({ visitorId: '7e0ad4c3-6fd1-4b0f-9b1a-5a3a1a3c9f10', stopping: new AbortController().signal, since: new Date(Date.now() - DAY_MS).toISOString(), openShifts: [] });
}

async function momentsOf(iiko: RecordedIiko, timeZone?: string) {
  const { shifts } = await read(iiko, timeZone);
  return shifts.flatMap(({ saleLines }) => saleLines.map(({ receiptNumber, soldAt }) => [receiptNumber, soldAt]));
}

describe('when something was sold', () => {
  test('is when its receipt was paid, by the clock of the till', async () => {
    const iiko = iikoWith([[1, `${DAY}T12:05:24.618`, 300, 2], [2, `${DAY}T12:07:00`, 90]], [[1, 'Борщ', 200], [1, 'Чай', 100], [2, 'Чай', 90]]);

    expect(await momentsOf(iiko)).toEqual([[1, '2026-12-24T09:05:24.618Z'], [1, '2026-12-24T09:05:24.618Z'], [2, '2026-12-24T09:07:00.000Z']]);
  });

  test('is the latest moment of a number that comes twice, and of all receipts without a number', async () => {
    const iiko = iikoWith(
      [[1, `${DAY}T14:00:00`, 100], [1, `${DAY}T12:00:00`, 100], [null, `${DAY}T11:00:00`, 50], [null, null, 50], [null, `${DAY}T13:30:00`, 50]],
      [[1, 'Борщ', 100], [1, 'Борщ', 100], [null, 'Чай', 50], [null, 'Чай', 50], [null, 'Чай', 50]],
    );

    expect(new Map(await momentsOf(iiko) as [number | null, string][])).toEqual(new Map([[1, '2026-12-24T11:00:00.000Z'], [null, '2026-12-24T10:30:00.000Z']]));
  });

  test('is not known if the till does not say it', async () => {
    expect(await momentsOf(iikoWith([[1, null, 100]], [[1, 'Борщ', 100]]))).toEqual([[1, null]]);
  });

  test('is not before the shift was opened, when the clocks are set back in between', async () => {
    vi.setSystemTime(new Date('2026-10-26T12:00:00Z'));
    const night = { openDate: '2026-10-25T02:50:00', closeDate: '2026-10-25T05:00:00' };
    const iiko = iikoWith([[1, '2026-10-25T02:10:00', 100]], [[1, 'Борщ', 100]], night, '2026-10-25');

    expect(await momentsOf(iiko, 'Europe/Berlin')).toEqual([[1, '2026-10-25T01:10:00.000Z']]);
  });
});

test('receipts are counted over all rows, and the point of sale comes from the list', async () => {
  const { shifts } = await read(iikoWith([[1, `${DAY}T12:00:00`, 100], [null, `${DAY}T13:00:00`, 100, 2]], [[1, 'Борщ', 100], [null, 'Чай', 50], [null, 'Чай', 50]]));

  expect(shifts).toMatchObject([{ receiptCount: 3, pointOfSaleId: POINT_OF_SALE.toLowerCase() }]);
});

describe('two reports that do not agree', () => {
  test.each<[string, Receipt[], Line[]]>([
    ['a receipt that is only in the first one', [[1, null, 100], [2, null, 0.01]], [[1, 'Борщ', 100]]],
    ['a receipt that is only in the second one', [[1, null, 100]], [[1, 'Борщ', 100], [2, 'Чай', 0]]],
    ['the same total, but of other receipts', [[1, null, 100], [2, null, 200]], [[1, 'Борщ', 200], [2, 'Чай', 100]]],
  ])('%s', async (_what, receipts, lines) => {
    expect(await read(iikoWith(receipts, lines))).toMatchObject({ shifts: [], refusedShifts: [7] });
  });

  test('cells that were rounded one by one are no disagreement', async () => {
    // 3 x 33.3333: 100.00 in the first report, 99.99 in the second one.
    const iiko = iikoWith([[1, null, 100, 3]], [[1, 'Борщ', 33.33], [1, 'Чай', 33.33], [1, 'Сок', 33.33]]);

    expect((await read(iiko)).refusedShifts).toEqual([]);
  });
});
