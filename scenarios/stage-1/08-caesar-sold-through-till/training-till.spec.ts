import { type Mapping, textOf } from '../../support/json.js';
import { expect, test } from '../../support/sales-system.js';
import { SERVER_CLOCK_OFFSET_MS } from '../../support/stock-system.js';
import { line, momentOf, nextDay, receipt, rowsOfList, tillDay, tillTime, trainingShift } from '../../support/training-shifts.js';
import { rowsOf, salesReport, type TrainingShift, type TrainingTill } from '../../support/training-till.js';

/** The training till tells when a receipt was paid and where the till works, and it can sell something right now. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const DEFAULT_POINT_OF_SALE = '1b17ee6b-c499-4916-9347-fe854d3067b4';
const POINT_OF_SALE = '7d2f1c55-90ab-4a57-8f0e-2b5f3f1d9e10';
/** As iiko prints a time. */
const LOCAL_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?$/;
const MINUTE_MS = 60_000;
const FIELDS = ['OpenDate.Typed', 'SessionNum', 'OrderNum', 'CloseTime'];

/** The clock of the shared system is hours ahead, and the training till belongs to it. */
function tillClock(): number {
  return Date.now() + SERVER_CLOCK_OFFSET_MS;
}

function reportOf(till: TrainingTill, { accountingDay }: Pick<TrainingShift, 'accountingDay'>, groupBy: readonly string[] = FIELDS): Promise<Mapping[]> {
  const aggregates = ['UniqOrderId', 'DishAmountInt', 'DishDiscountSumInt'];
  const body = salesReport({ groupBy, aggregates, from: accountingDay, to: nextDay(accountingDay) });
  return till.withPlace(async (token) => rowsOf(await till.reportSales(token, body)));
}

function listOf(till: TrainingTill): Promise<Mapping[]> {
  return till.withPlace(async (token) => rowsOfList((await till.listShifts(token, tillDay(-20), tillDay(2))).text));
}

test('the report tells the time of a receipt exactly as it was given, and receipts of different times stand apart', async ({ trade }) => {
  const { till } = trade.stock;
  const day = tillDay(-1);
  const [tea, cake] = [line('Чай', '180'), line('Торт', '340.5')];
  const shift = trainingShift({
    receipts: [
      { ...receipt(1, tea, cake), closedAt: `${day}T12:05:24.618` },
      { ...receipt(null, tea), closedAt: `${day}T13:00:00` },
      { ...receipt(null, tea), closedAt: `${day}T13:00:00` },
      { ...receipt(null, tea), closedAt: `${day}T14:00:00` },
      receipt(2, tea),
    ],
  });
  await till.putShifts(shift);

  const rows = await reportOf(till, shift);

  const shown = rows.map((row) => [row['OrderNum'], row['CloseTime'], row['UniqOrderId'], row['DishDiscountSumInt']]);
  expect(shown).toHaveLength(4);
  expect(shown).toEqual(
    expect.arrayContaining([
      [1, `${day}T12:05:24.618`, 1, 520.5],
      [null, `${day}T13:00:00`, 2, 360],
      [null, `${day}T14:00:00`, 1, 180],
      // Without a time of its own a receipt was paid when the shift was closed.
      [2, shift.closedAt, 1, 180],
    ]),
  );
  expect(Object.keys(rows[0] ?? {}).toSorted(), 'only what was asked for').toEqual(
    ['CloseTime', 'DishAmountInt', 'DishDiscountSumInt', 'OpenDate.Typed', 'OrderNum', 'SessionNum', 'UniqOrderId'].toSorted(),
  );
  const byDish = await reportOf(till, shift, ['CloseTime', 'DishName']);
  expect(byDish, 'the time goes together with other fields').toHaveLength(5);
});

test('in an open shift a receipt without a time was paid when it was put into the till', async ({ trade }) => {
  const { till } = trade.stock;
  const shift = trainingShift({ closedAt: null, receipts: [receipt(1, line('Чай', '180'))] });
  const before = tillClock();
  await till.putShifts(shift);
  const after = tillClock();

  const [row] = await reportOf(till, shift);

  const time = String(row?.['CloseTime']);
  expect(time).toMatch(LOCAL_TIME);
  expect(momentOf(time)).toBeGreaterThanOrEqual(before - 1000);
  expect(momentOf(time)).toBeLessThanOrEqual(after + 1000);
  expect((await reportOf(till, shift))[0], 'and stays as it is').toEqual(row);
});

test('a shift names its point of sale, and all the others have the one of before', async ({ trade }) => {
  const { till } = trade.stock;
  const [named, usual] = [trainingShift({ pointOfSale: POINT_OF_SALE }), trainingShift()];
  await till.putShifts(named, usual);

  const shifts = new Map((await listOf(till)).map((shift) => [shift['sessionNumber'], shift['pointOfSale']]));

  expect([shifts.get(named.number), shifts.get(usual.number)]).toEqual([POINT_OF_SALE, DEFAULT_POINT_OF_SALE]);
});

test('a time or a point of sale that cannot be is refused, and the till keeps what it had', async ({ trade }) => {
  const { till } = trade.stock;
  const shift = trainingShift();
  await till.putShifts(shift);
  const wrong: Readonly<Record<string, object>> = {
    'a time with a zone': { ...shift, receipts: [{ ...receipt(1), closedAt: '2026-12-24T10:00:00Z' }] },
    'a day that does not exist': { ...shift, receipts: [{ ...receipt(1), closedAt: '2026-02-30T10:00:00' }] },
    'a name in place of a UUID': { ...shift, pointOfSale: 'Касса на Речной' },
  };
  for (const [what, body] of Object.entries(wrong)) {
    const { status } = await till.ask('PUT', '/training/shifts', { json: { shifts: [body] } });
    expect.soft(status, what).toBe(400);
  }
  expect((await reportOf(till, shift)).map((row) => row['OrderNum'])).toEqual([1, 2]);
});

test('a sale of now opens a shift with the next number, the next one joins it, and closing it ends it', async ({ trade }) => {
  const { till } = trade.stock;
  const yesterday = trainingShift();
  // Opened yesterday and never closed: it is not the shift of today.
  const forgotten = trainingShift({ closedAt: null });
  await till.putShifts(yesterday, forgotten);
  const caesar = { dishCode: '00012', dishName: 'Салат «Цезарь»', quantity: '10', sum: '4500' };
  const today = { accountingDay: tillTime(SERVER_CLOCK_OFFSET_MS).slice(0, 10) };
  const before = tillClock();

  await till.sell(caesar);
  await till.sell({ ...caesar, quantity: '0.5', sum: '225.5' });

  const opened = (await listOf(till)).filter(({ sessionNumber }) => sessionNumber !== yesterday.number && sessionNumber !== forgotten.number);
  expect(opened).toHaveLength(1);
  expect(opened[0]).toMatchObject({ sessionNumber: Math.max(yesterday.number, forgotten.number) + 1, closeDate: null, sessionStatus: 'OPEN', pointOfSale: DEFAULT_POINT_OF_SALE });
  expect(Math.abs(momentOf(String(opened[0]?.['openDate'])) - before)).toBeLessThan(MINUTE_MS);
  const rows = await reportOf(till, today);
  expect(rows.map((row) => [row['SessionNum'], row['UniqOrderId'], row['DishAmountInt'], row['DishDiscountSumInt']])).toEqual([
    [opened[0]?.['sessionNumber'], 1, 10, 4500],
    [opened[0]?.['sessionNumber'], 1, 0.5, 225.5],
  ]);
  expect(new Set(rows.map((row) => row['OrderNum'])).size, 'every receipt has a number of its own').toBe(2);
  for (const row of rows) expect(Math.abs(momentOf(String(row['CloseTime'])) - before)).toBeLessThan(MINUTE_MS);

  await till.closeShift();
  const closed = (await listOf(till)).find(({ sessionNumber }) => sessionNumber === opened[0]?.['sessionNumber']);
  expect(closed?.['closeDate']).toMatch(LOCAL_TIME);
  expect(Math.abs(momentOf(textOf(closed?.['closeDate'])) - before)).toBeLessThan(MINUTE_MS);
  expect(await reportOf(till, today), 'the receipts stay as they were').toEqual(rows);

  await till.sell(caesar);
  const numbers = (await listOf(till)).map(({ sessionNumber }) => Number(sessionNumber));
  expect(Math.max(...numbers), 'one more shift on the same day').toBe(Number(opened[0]?.['sessionNumber']) + 1);
  await till.closeShift();
});

test('a sale that makes no sense is refused', async ({ trade }) => {
  const { till } = trade.stock;
  await till.putShifts();
  for (const body of [{}, { dishCode: '00012', dishName: 'Салат', quantity: 10, sum: '4500' }, { dishCode: '00012', dishName: 'Салат', quantity: 'десять', sum: '4500' }]) {
    expect.soft((await till.ask('POST', '/training/sales', { json: body })).status, JSON.stringify(body)).toBe(400);
  }
  expect(await listOf(till)).toEqual([]);
});
