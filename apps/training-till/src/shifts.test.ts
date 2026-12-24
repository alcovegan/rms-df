import { afterEach, beforeEach, describe, expect, test } from 'vitest';

import { type Visitor, visitTill } from './test-support/visitor.ts';

const PLAIN_TEXT = 'text/plain;charset=utf-8';
const LIST = '/resto/api/v2/cashshifts/list';
const REPORT = '/resto/api/v2/reports/olap';

const line = (dishName: string, sum: string, quantity = '1') => ({ dishCode: `0${dishName.length}`, dishName, quantity, sum });

const FRIDAY = {
  number: 17,
  accountingDay: '2026-12-18',
  openedAt: '2026-12-18T09:56:32.93',
  closedAt: '2026-12-18T22:28:18',
  receipts: [
    { number: 1, lines: [line('Кофе', '0.1'), line('Кофе', '0.2'), line('Торт', '350.50', '0.35')] },
    { number: null, lines: [line('Кофе', '0.10')] },
    { number: null, lines: [line('Кофе', '0.7', '2')] },
  ],
};
/** Opened late in the evening, so it belongs to the next accounting day. */
const SATURDAY = {
  number: 18,
  accountingDay: '2026-12-19',
  openedAt: '2026-12-18T23:30:00',
  closedAt: null,
  receipts: [{ number: 1, lines: [line('Чай', '90')] }],
};

let visitor: Visitor;
let token: string;

beforeEach(async () => {
  visitor = await visitTill();
  token = await visitor.takePlace();
  await visitor.putShifts(FRIDAY, SATURDAY);
});
afterEach(() => visitor.leave());

type Row = Readonly<Record<string, unknown>>;

describe('the list of shifts', () => {
  const list = (query: Readonly<Record<string, string>>) =>
    visitor.ask('GET', `${LIST}?${new URLSearchParams(query).toString()}`, { token });
  const days = { openDateFrom: '2026-12-18', openDateTo: '2026-12-18' };
  const numbers = async (query: Readonly<Record<string, string>>) =>
    (JSON.parse((await list(query)).text) as Row[]).map((row) => row['sessionNumber']);

  test('a closed and an open shift in the form of iiko', async () => {
    const { type, text } = await list({ ...days, status: 'ANY' });

    expect(type).toBe('application/json;charset=utf-8');
    const [closed, open] = JSON.parse(text) as Row[];
    expect(closed).toMatchObject({
      id: expect.stringMatching(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/) as unknown,
      sessionNumber: 17,
      openDate: '2026-12-18T09:56:32.93',
      closeDate: '2026-12-18T22:28:18',
      acceptDate: null,
      payOrders: 351.6,
      sessionStatus: 'UNACCEPTED',
    });
    expect(open).toMatchObject({ sessionNumber: 18, closeDate: null, sessionStatus: 'OPEN', payOrders: 90 });
    // Not a word that would help: iiko does not say these things here.
    expect(Object.keys(closed ?? {})).not.toContain('operationDay');
    expect(Object.keys(closed ?? {})).toHaveLength(24);
  });

  test('money is written without a trace of binary fractions and without padding', async () => {
    const { text } = await list({ ...days, status: 'CLOSED' });

    expect(text).toContain('"payOrders":351.6,');
  });

  test('both days of the period count, by the time of opening', async () => {
    expect(await numbers({ ...days, status: 'ANY' })).toEqual([17, 18]);
    expect(await numbers({ openDateFrom: '2026-12-19', openDateTo: '2026-12-25', status: 'ANY' })).toEqual([]);
  });

  test.each([
    ['OPEN', [18]],
    ['CLOSED', [17]],
    ['UNACCEPTED', [17]],
    ['ACCEPTED', []],
    ['HASWARNINGS', []],
  ])('status %s chooses %j', async (status, expected) => {
    expect(await numbers({ ...days, status })).toEqual(expected);
  });

  test.each([
    ['no status', { ...days }],
    ['an unknown status', { ...days, status: 'ALL' }],
    ['a filter that this till cannot do', { ...days, status: 'ANY', departmentId: '1b17ee6b-c499-4916-9347-fe854d3067b4' }],
    ['no period', { status: 'ANY' }],
    ['a day in another form', { openDateFrom: '18.12.2026', openDateTo: '2026-12-18', status: 'ANY' }],
    ['a day that does not exist', { openDateFrom: '2026-02-30', openDateTo: '2026-12-18', status: 'ANY' }],
  ])('%s is refused with plain text', async (_what, query) => {
    expect(await list(query)).toMatchObject({ status: 400, type: PLAIN_TEXT });
  });

  test('a corrected shift keeps its id, the same number on another day has another one', async () => {
    const ids = async () => (JSON.parse((await list({ ...days, status: 'ANY' })).text) as Row[]).map((row) => row['id']);
    const before = await ids();
    expect(new Set(before).size).toBe(2);

    await visitor.putShifts({ ...FRIDAY, closedAt: null, receipts: [] }, { ...SATURDAY, number: 17 });

    const after = await ids();
    expect(after[0]).toBe(before[0]);
    expect(new Set([...before, ...after]).size).toBe(3);
  });
});

const PERIOD = {
  filterType: 'DateRange',
  periodType: 'CUSTOM',
  from: '2026-12-18T00:00:00.000',
  to: '2026-12-20T00:00:00.000',
};

function report(changes: Readonly<Record<string, unknown>> = {}, filters: Readonly<Record<string, unknown>> = {}) {
  return {
    reportType: 'SALES',
    buildSummary: false,
    groupByRowFields: ['OpenDate.Typed', 'SessionNum'],
    groupByColFields: [],
    aggregateFields: ['UniqOrderId', 'DishAmountInt', 'DishDiscountSumInt'],
    filters: { 'OpenDate.Typed': PERIOD, ...filters },
    ...changes,
  };
}

describe('the report of sales', () => {
  const ask = (json: unknown) => visitor.ask('POST', REPORT, { token, json });
  const rows = async (json: unknown) => (JSON.parse((await ask(json)).text) as { data: Row[] }).data;

  test('groups by receipt and dish, receipts without a number fall together', async () => {
    const fields = ['OpenDate.Typed', 'SessionNum', 'OrderNum', 'DishCode', 'DishName'];
    const { type, text } = await ask(report({ groupByRowFields: fields }, { SessionNum: { filterType: 'Range', from: 17, to: 18 } }));

    expect(type).toBe('application/json;charset=utf-8');
    const common = { 'OpenDate.Typed': '2026-12-18', SessionNum: 17, DishCode: '04' };
    expect(JSON.parse(text)).toEqual({
      data: [
        { ...common, OrderNum: null, DishName: 'Кофе', UniqOrderId: 2, DishAmountInt: 3, DishDiscountSumInt: 0.8 },
        { ...common, OrderNum: 1, DishName: 'Кофе', UniqOrderId: 1, DishAmountInt: 2, DishDiscountSumInt: 0.3 },
        { ...common, OrderNum: 1, DishName: 'Торт', UniqOrderId: 1, DishAmountInt: 0.35, DishDiscountSumInt: 350.5 },
      ],
      summary: [],
    });
  });

  test('counts every receipt of a shift once, an open shift is there too', async () => {
    expect(await rows(report())).toEqual([
      { 'OpenDate.Typed': '2026-12-18', SessionNum: 17, UniqOrderId: 3, DishAmountInt: 5.35, DishDiscountSumInt: 351.6 },
      { 'OpenDate.Typed': '2026-12-19', SessionNum: 18, UniqOrderId: 1, DishAmountInt: 1, DishDiscountSumInt: 90 },
    ]);
  });

  test('the period goes by the accounting day and leaves out its end', async () => {
    const oneDay = { ...PERIOD, to: '2026-12-19T00:00:00.000' };

    expect((await rows(report({}, { 'OpenDate.Typed': oneDay }))).map((row) => row['SessionNum'])).toEqual([17]);
    const withEnd = { ...oneDay, from: '2026-12-18', to: '2026-12-19', includeHigh: true };
    expect((await rows(report({}, { 'OpenDate.Typed': withEnd }))).map((row) => row['SessionNum'])).toEqual([17, 18]);
  });

  test.each([
    ['numbers without the upper end', { SessionNum: { filterType: 'Range', from: 17, to: 18 } }, [17]],
    ['numbers with the upper end', { SessionNum: { filterType: 'Range', from: 17, to: 18, includeHigh: true } }, [17, 18]],
    ['only deleted', { OrderDeleted: { filterType: 'IncludeValues', values: ['DELETED'] } }, []],
    ['all but deleted', { DeletedWithWriteoff: { filterType: 'ExcludeValues', values: ['DELETED_WITH_WRITEOFF'] } }, [17, 18]],
  ])('filter: %s', async (_what, filters, expected) => {
    expect((await rows(report({}, filters))).map((row) => row['SessionNum'])).toEqual(expected);
  });

  test.each([
    ['another kind of report', report({ reportType: 'TRANSACTIONS' })],
    ['an unknown field', report({ groupByRowFields: ['SessionNum', 'WaiterName'] })],
    ['an aggregate among the groups', report({ groupByRowFields: ['UniqOrderId'] })],
    ['an unknown aggregate', report({ aggregateFields: ['DishSumInt'] })],
    ['columns', report({ groupByColFields: ['SessionNum'] })],
    ['totals', report({ buildSummary: true })],
    ['totals, written as a text', report({ buildSummary: 'true' })],
    ['an unknown filter', report({}, { OrderType: { filterType: 'IncludeValues', values: [] } })],
    ['a filter of a wrong type', report({}, { SessionNum: { filterType: 'IncludeValues', values: ['17'] } })],
    ['no filter by date', report({ filters: {} })],
    ['a period of 32 days', report({}, { 'OpenDate.Typed': { ...PERIOD, to: '2027-01-19T00:00:00.000' } })],
    ['no object at all', 'report'],
  ])('%s is refused with plain text', async (_what, body) => {
    const answer = await ask(body);

    expect(answer).toMatchObject({ status: 400, type: PLAIN_TEXT });
    expect(answer.text).not.toBe('');
  });

  test.each([
    ['broken JSON', '{"reportType":', 'application/json'],
    ['a right report that is not called JSON', JSON.stringify(report()), 'text/plain'],
  ])('%s is refused with plain text', async (_what, body, type) => {
    expect(await visitor.send(REPORT, { token, body, type })).toMatchObject({ status: 400, type: PLAIN_TEXT });
  });

  test('the type of the body is written as the documents write it', async () => {
    const type = 'Application/json; charset=utf-8';

    expect((await visitor.send(REPORT, { token, body: JSON.stringify(report()), type })).status).toBe(200);
  });
});

test('late sales: the shift is in the list at once, until then the report knows only the earlier sales', async () => {
  const total = async () => {
    const { text } = await visitor.ask('POST', REPORT, { token, json: report({ groupByRowFields: ['SessionNum'] }) });
    return (JSON.parse(text) as { data: Row[] }).data.map((row) => [row['SessionNum'], row['DishDiscountSumInt']]);
  };
  await visitor.configure({ salesDelaySeconds: 0.2 });

  await visitor.putShifts(FRIDAY, SATURDAY, { ...SATURDAY, number: 19 });

  const { text } = await visitor.ask('GET', `${LIST}?openDateFrom=2026-12-18&openDateTo=2026-12-18&status=OPEN`, { token });
  expect(JSON.parse(text)).toHaveLength(2);
  expect(await total()).toEqual([[17, 351.6], [18, 90]]);
  await expect.poll(total).toEqual([[17, 351.6], [18, 90], [19, 90]]);
});
