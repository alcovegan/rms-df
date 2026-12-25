import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { TillFailure, type TillProblem, type TillShift } from '../till/till.ts';
import { createIikoTill, type IikoTillOptions } from './iiko-till.ts';
import {
  isLineReport,
  json,
  LINE_REPORT,
  linesOf,
  LIST,
  LOG_IN,
  LOG_OUT,
  RECORDED_AT,
  RecordedIiko,
  REPORT,
  SHIFT_LIST,
  SHIFT_REPORT,
  text,
  TOKEN,
} from './test-support/recorded-iiko.ts';

const VISITOR_ID = '7e0ad4c3-6fd1-4b0f-9b1a-5a3a1a3c9f10';
const NEVER = () => new Promise<Response>(() => {});

beforeEach(() => {
  vi.useFakeTimers({ now: RECORDED_AT });
});
afterEach(() => {
  vi.useRealTimers();
});

const WEEK_MS = 7 * 86_400_000;

function visit(iiko: Pick<RecordedIiko, 'request'>, options: Partial<IikoTillOptions> = {}, stopping = new AbortController().signal) {
  const till = createIikoTill({
    url: 'https://iiko.example',
    login: 'exchange',
    password: 'пароль',
    timeZone: 'Europe/Moscow',
    request: iiko.request,
    onPlaceLost: () => {},
    ...options,
  });
  const since = new Date(Date.now() - WEEK_MS).toISOString();
  return till.readShifts({ visitorId: VISITOR_ID, stopping, since, openShifts: [] });
}

async function read(...args: Parameters<typeof visit>): Promise<readonly TillShift[]> {
  return (await visit(...args)).shifts;
}

async function problemOf(reading: Promise<unknown>): Promise<TillProblem> {
  const error: unknown = await reading.then(
    () => new Error('The till has not failed'),
    (reason: unknown) => reason,
  );
  if (!(error instanceof TillFailure)) throw error;
  return error.problem;
}

function shiftNumber(shifts: readonly TillShift[], number: number): TillShift {
  const shift = shifts.find((candidate) => candidate.number === number);
  if (!shift) throw new Error(`There is no shift ${number}`);
  return shift;
}

describe('what a visit brings', () => {
  test('a shift with its times in UTC, the day and the number of receipts from the report', async () => {
    const shifts = await read(new RecordedIiko());

    expect(shifts).toHaveLength(2);
    expect(shiftNumber(shifts, 583)).toMatchObject({
      tillShiftId: '1c81b65a-1b8a-428f-8a74-2c994a928a86',
      accountingDay: '2017-02-21',
      openedAt: '2017-02-21T06:56:32.937Z',
      closedAt: '2017-02-21T19:28:18.630Z',
      receiptCount: 4,
    });
  });

  test('sale lines with exact numbers, also without a receipt number or a code', async () => {
    const shifts = await read(new RecordedIiko());

    expect(linesOf(shiftNumber(shifts, 583))).toEqual([
      'null | 0012 | Соус | 3 | 0.2',
      '1 | null | Пицца  | 0.35 | 0.1',
      '2 | 0031 | Стейк | 3 | 21351',
    ]);
    expect(linesOf(shiftNumber(shifts, 145))).toEqual(['1 | 0012 | Соус | 1 | 0.1']);
  });

  test('times are those of the place where the till stands', async () => {
    const shifts = await read(new RecordedIiko(), { timeZone: 'Asia/Vladivostok' });

    expect(shiftNumber(shifts, 583).openedAt).toBe('2017-02-20T23:56:32.937Z');
  });

  test('a shift closed in the hour that comes twice in autumn does not end before it began', async () => {
    vi.setSystemTime(new Date('2026-10-26T12:00:00Z'));
    const shift = { id: TOKEN, sessionNumber: 1, openDate: '2026-10-25T02:55:00', closeDate: '2026-10-25T02:10:00' };
    const iiko = new RecordedIiko({
      [LIST]: () => json(JSON.stringify([shift])),
      [REPORT]: () => json('{"data":[],"summary":[]}'),
    });

    const [found] = await read(iiko, { timeZone: 'Europe/Berlin' });

    expect(found).toMatchObject({ openedAt: '2026-10-25T00:55:00.000Z', closedAt: '2026-10-25T01:10:00.000Z' });
  });

  // Java writes numbers from ten million on like this.
  test.each([
    ['1.23456789E7', '12345678.9'],
    ['1.0E7', '10000000'],
    ['5E-3', '0.005'],
    ['-1.25e2', '-125'],
    ['12345678901234567.89', '12345678901234567.89'],
  ])('a sum written as %s is exactly %s', async (written, exact) => {
    const report = (body: string) => body.replace(/"DishDiscountSumInt": 0\.1,/, `"DishDiscountSumInt": ${written},`);
    const iiko = new RecordedIiko({ [REPORT]: (call) => json(report(isLineReport(call) ? LINE_REPORT : SHIFT_REPORT)) });

    const [line] = shiftNumber(await read(iiko), 145).saleLines;

    expect(line?.sum.toString()).toBe(exact);
  });

  test('an open shift has no time of closing, whether iiko writes null or nothing', async () => {
    for (const closeDate of ['"closeDate":null,', '']) {
      const list = SHIFT_LIST.replaceAll(/"closeDate":"[^"]*",/g, closeDate);
      const shifts = await read(new RecordedIiko({ [LIST]: () => json(list) }));
      expect(shiftNumber(shifts, 583).closedAt).toBeNull();
    }
  });

  test('a shift without sales has no accounting day yet', async () => {
    const shifts = await read(new RecordedIiko({ [REPORT]: () => json('{"data":[],"summary":[]}') }));

    expect(shiftNumber(shifts, 583)).toMatchObject({ accountingDay: null, receiptCount: 0, saleLines: [] });
  });

  test('without shifts there is nothing to ask the report about', async () => {
    const iiko = new RecordedIiko({ [LIST]: () => json('[]') });

    expect(await read(iiko)).toEqual([]);
    expect(iiko.errands).toEqual([LOG_IN, LIST, LOG_OUT]);
  });
});

describe('which sales belong to which shift', () => {
  const list = (...shifts: readonly (readonly [id: string, number: number, openedAt: string])[]) =>
    JSON.stringify(
      shifts.map(([id, sessionNumber, openDate]) => ({
        id: `00000000-0000-0000-0000-00000000000${id}`,
        sessionNumber,
        openDate,
        closeDate: null,
      })),
    );
  /** Every group has one receipt. Its sum tells the groups apart. */
  function reports(...groups: readonly (readonly [day: string, number: number, sum: number])[]) {
    const rows = groups.map(([day, number, sum]) => ({
      'OpenDate.Typed': day,
      SessionNum: number,
      OrderNum: 1,
      DishCode: '1',
      DishName: 'Чай',
      UniqOrderId: 1,
      DishAmountInt: 1,
      DishDiscountSumInt: sum,
    }));
    return () => json(JSON.stringify({ data: rows, summary: [] }));
  }
  async function match(shiftList: string, report: () => Response) {
    const shifts = await read(new RecordedIiko({ [LIST]: () => json(shiftList), [REPORT]: report }));
    return shifts.map(({ accountingDay, saleLines }) => [accountingDay, ...saleLines.map(({ sum }) => sum.toString())]);
  }

  test('a shift opened late in the evening belongs to the next day', async () => {
    expect(await match(list(['1', 7, '2017-02-20T23:30:00']), reports(['2017-02-21', 7, 90]))).toEqual([['2017-02-21', '90']]);
  });

  test('a shift opened after midnight may belong to the day before', async () => {
    expect(await match(list(['1', 7, '2017-02-21T00:40:00']), reports(['2017-02-20', 7, 90]))).toEqual([['2017-02-20', '90']]);
  });

  test('a number that repeats a few days later', async () => {
    const shifts = list(['1', 7, '2017-02-16T10:00:00'], ['2', 7, '2017-02-20T10:00:00']);

    expect(await match(shifts, reports(['2017-02-20', 7, 20], ['2017-02-16', 7, 16]))).toEqual([
      ['2017-02-16', '16'],
      ['2017-02-20', '20'],
    ]);
  });

  test('a number that repeats every day: sales are never counted twice', async () => {
    const shifts = list(['1', 1, '2017-02-20T10:00:00'], ['2', 1, '2017-02-21T10:00:00']);

    expect(await match(shifts, reports(['2017-02-20', 1, 20]))).toEqual([['2017-02-20', '20'], [null]]);
    expect(await match(shifts, reports(['2017-02-20', 1, 20], ['2017-02-21', 1, 21]))).toEqual([
      ['2017-02-20', '20'],
      ['2017-02-21', '21'],
    ]);
  });

  test('sales of a shift that is not in the list yet wait for the next visit', async () => {
    expect(await match(list(['1', 7, '2017-02-21T10:00:00']), reports(['2017-02-21', 7, 90], ['2017-02-22', 8, 50]))).toEqual([
      ['2017-02-21', '90'],
    ]);
  });
});

describe('the questions', () => {
  test('one after another: login, list, two reports, logout', async () => {
    const iiko = new RecordedIiko();

    await read(iiko);

    expect(iiko.errands).toEqual([LOG_IN, LIST, REPORT, REPORT, LOG_OUT]);
  });

  test('the password goes only into the body, as a hash, together with the constant id of RMS', async () => {
    const iiko = new RecordedIiko();

    await read(iiko);

    const [logIn, ...others] = iiko.calls;
    expect(logIn?.headers.get('content-type')).toBe('application/x-www-form-urlencoded');
    // printf 'пароль' | shasum
    const pass = '5670b4358ae287fe8e74c2ff6f6293f905409077';
    expect(Object.fromEntries(new URLSearchParams(logIn?.body))).toEqual({
      login: 'exchange',
      pass,
      licenseRequestId: VISITOR_ID,
    });
    expect([...(logIn?.query ?? [])]).toEqual([]);
    for (const { headers, query } of others) {
      expect(headers.get('cookie')).toBe(`key=${TOKEN}`);
      expect(query.has('key')).toBe(false);
    }
  });

  // Two days more than the period: the shifts next to it are needed to tell the sales apart.
  test('shifts opened in the last seven days by the clock of the till', async () => {
    // In Moscow it is already the 23rd.
    vi.setSystemTime(new Date('2017-02-22T21:30:00Z'));
    const iiko = new RecordedIiko();

    await read(iiko);

    const query = iiko.calls.find(({ errand }) => errand === LIST)?.query;
    expect(Object.fromEntries(query ?? [])).toEqual({ openDateFrom: '2017-02-14', openDateTo: '2017-02-23', status: 'ANY' });
  });

  test('the reports cover the accounting days around, without totals and deleted dishes', async () => {
    const iiko = new RecordedIiko();

    await read(iiko);

    const reports = iiko.calls.filter(({ errand }) => errand === REPORT);
    expect(reports.map(({ headers }) => headers.get('content-type'))).toEqual(['application/json', 'application/json']);
    const questions = reports.map(({ body }) => JSON.parse(body) as unknown);
    expect(questions).toMatchObject([
      {
        // By the receipt too as soon as RMS asks when it was paid. The scenarios of ticket 08 name all the fields.
        groupByRowFields: expect.arrayContaining(['OpenDate.Typed', 'SessionNum']) as unknown,
        aggregateFields: ['UniqOrderId', 'DishAmountInt', 'DishDiscountSumInt'],
        groupByColFields: [],
      },
      {
        groupByRowFields: ['OpenDate.Typed', 'SessionNum', 'OrderNum', 'DishCode', 'DishName'],
        aggregateFields: ['DishAmountInt', 'DishDiscountSumInt'],
        groupByColFields: [],
      },
    ]);
    for (const question of questions) {
      expect(question).toMatchObject({
        reportType: 'SALES',
        buildSummary: false,
        filters: {
          'OpenDate.Typed': {
            filterType: 'DateRange',
            periodType: 'CUSTOM',
            from: '2017-02-14T00:00:00.000',
            to: '2017-02-24T00:00:00.000',
          },
          DeletedWithWriteoff: { filterType: 'IncludeValues', values: ['NOT_DELETED'] },
          OrderDeleted: { filterType: 'IncludeValues', values: ['NOT_DELETED'] },
        },
      });
    }
  });

  test('a sale between the two reports: both are asked again, until they agree', async () => {
    const grown = LINE_REPORT.replace('"DishDiscountSumInt": 21351,', '"DishDiscountSumInt": 21441,');
    const answers = [SHIFT_REPORT, grown, SHIFT_REPORT.replace('21351.3', '21441.3'), grown];
    const iiko = new RecordedIiko({ [REPORT]: () => json(answers.shift() ?? '') });

    const shift = shiftNumber(await read(iiko), 583);

    expect(shift.saleLines.at(-1)?.sum.toString()).toBe('21441');
    expect(iiko.errands).toEqual([LOG_IN, LIST, REPORT, REPORT, REPORT, REPORT, LOG_OUT]);
  });

  test('reports that never agree are not a shift', async () => {
    const iiko = new RecordedIiko({
      [REPORT]: (call) => json(isLineReport(call) ? '{"data":[],"summary":[]}' : SHIFT_REPORT),
    });

    expect(await visit(iiko)).toMatchObject({ shifts: [], refusedShifts: [583, 145] });
    expect(iiko.errands.at(-1)).toBe(LOG_OUT);
  });

  test('dishes of a shift whose receipts are unknown are no shift either', async () => {
    const iiko = new RecordedIiko({
      [REPORT]: (call) => json(isLineReport(call) ? LINE_REPORT : '{"data":[],"summary":[]}'),
    });

    expect(await visit(iiko)).toMatchObject({ shifts: [], refusedShifts: [583, 145], leftovers: [] });
  });

  test('a trace of binary fractions in a sum of iiko is not a disagreement', async () => {
    const noisy = SHIFT_REPORT.replace('21351.3', '21351.300000000003');
    const iiko = new RecordedIiko({ [REPORT]: (call) => json(isLineReport(call) ? LINE_REPORT : noisy) });

    expect(await read(iiko)).toHaveLength(2);
  });
});

describe('failures', () => {
  const NO_PLACE = 'License enhancement is required: no connections available for module 28008806';
  const page = '<html><body>Сервер запускается</body></html>';

  test.each<[string, string, () => Response, TillProblem]>([
    ['no free place', LOG_IN, () => text(NO_PLACE, 403), 'no_free_place'],
    ['a licence without this module', LOG_IN, () => text('Module 28008806 is blocked within current license', 403), 'login_refused'],
    ['a user without the right', LOG_IN, () => text('Permission denied', 403), 'login_refused'],
    ['a wrong password', LOG_IN, () => text('Неверный логин или пароль', 401), 'login_refused'],
    ['a page instead of a token', LOG_IN, () => text(page), 'till_answer_wrong'],
    ['a token inside of another text', LOG_IN, () => text(`<string>${TOKEN}</string>`), 'till_answer_wrong'],
    ['a login that has moved', LOG_IN, () => text('', 302), 'till_answer_wrong'],
    ['a server that is starting', LOG_IN, () => text(page, 503), 'till_unavailable'],
    ['no right to see the shifts', LIST, () => text('Permission denied', 403), 'login_refused'],
    ['a page instead of the shifts', LIST, () => text(page), 'till_answer_wrong'],
    ['an object instead of a list', LIST, () => json('{"error":"unknown"}'), 'till_answer_wrong'],
    ['a shift without a number', LIST, () => json(SHIFT_LIST.replace('"sessionNumber":583,', '')), 'till_answer_wrong'],
    ['a time that is no time', LIST, () => json(SHIFT_LIST.replace('T09:56', 'T29:56')), 'till_answer_wrong'],
    ['one shift twice', LIST, () => json(SHIFT_LIST.replace('43aab17c-ab23-4d5a-91f0-9fa39fac8612', '1c81b65a-1b8a-428f-8a74-2c994a928a86')), 'till_answer_wrong'],
    ['an unknown address', LIST, () => text('', 404), 'till_answer_wrong'],
    ['a half of the report', REPORT, () => json(LINE_REPORT.slice(0, 200)), 'till_answer_wrong'],
    ['a report without data', REPORT, () => json('{}'), 'till_answer_wrong'],
    ['a report with an unknown field', REPORT, () => text('Unknown OLAP field DishCode', 400), 'till_answer_wrong'],
    ['an error of iiko itself', REPORT, () => text('java.net.SocketException: Connection reset', 500), 'till_unavailable'],
  ])('%s', async (_what, errand, answer, problem) => {
    const iiko = new RecordedIiko({ [errand]: answer });

    expect(await problemOf(read(iiko))).toBe(problem);
    // The place is given back, unless there was none.
    expect(iiko.errands.at(-1)).toBe(errand === LOG_IN ? LOG_IN : LOG_OUT);
  });

  test.each([
    ['no sum', '"DishDiscountSumInt": 21351,', '"DishDiscountSumInt": null,'],
    ['a sum as a text', '"DishDiscountSumInt": 21351,', '"DishDiscountSumInt": "21351",'],
    ['half a receipt', '"OrderNum": 2,', '"OrderNum": 2.5,'],
    ['a number that no database keeps', '"OrderNum": 2,', '"OrderNum": 99999999999,'],
    ['a dish name with a zero byte', '"Стейк"', String.raw`"\u0000"`],
    ['no day', '"OpenDate.Typed": "2017-02-21", "OrderNum": 2', '"OpenDate.Typed": "2017-02-30", "OrderNum": 2'],
  ])('a row with %s is not taken for a sale', async (_what, before, after) => {
    const broken = LINE_REPORT.replace(before, after);
    expect(broken).not.toBe(LINE_REPORT);
    const iiko = new RecordedIiko({ [REPORT]: (call) => json(isLineReport(call) ? broken : SHIFT_REPORT) });

    expect(await problemOf(read(iiko))).toBe('till_answer_wrong');
  });

  test('a sum beyond all bounds, although both reports agree about it', async () => {
    const endless = (body: string) => body.replace(/"DishDiscountSumInt": 0\.1,/, '"DishDiscountSumInt": 1E400,');
    const iiko = new RecordedIiko({ [REPORT]: (call) => json(endless(isLineReport(call) ? LINE_REPORT : SHIFT_REPORT)) });

    expect(await problemOf(read(iiko))).toBe('till_answer_wrong');
  });

  test('a login that has moved: another address gets nothing, the password least of all', async () => {
    vi.useRealTimers();
    const visitors: string[] = [];
    const stranger = createServer((request, response) => {
      visitors.push(request.url ?? '');
      response.end(TOKEN);
    }).listen(0, '127.0.0.1');
    await once(stranger, 'listening');
    const moved = `http://127.0.0.1:${(stranger.address() as AddressInfo).port}/login`;
    // Such a redirect repeats the request together with its body.
    const iiko = createServer((_request, response) => response.writeHead(307, { location: moved }).end()).listen(0, '127.0.0.1');
    await once(iiko, 'listening');
    const url = `http://127.0.0.1:${(iiko.address() as AddressInfo).port}`;

    const problem = await problemOf(visit({ request: fetch }, { url }));
    for (const server of [iiko, stranger]) server.close().closeAllConnections();

    expect(visitors).toEqual([]);
    expect(problem).toBe('till_answer_wrong');
  });

  test('a refused connection', async () => {
    const iiko = new RecordedIiko({
      [LOG_IN]: () => Promise.reject(new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED') })),
    });

    expect(await problemOf(read(iiko))).toBe('till_unavailable');
  });

  test('neither the password nor its hash gets into the message', async () => {
    const iiko = new RecordedIiko({ [LOG_IN]: ({ body }) => text(`Неверный логин: ${body}`, 401) });

    const error: unknown = await read(iiko).catch((reason: unknown) => reason);

    expect(String(error)).toContain('401');
    expect(String(error)).not.toMatch(/5670b435|exchange/);
  });

  test('silence for half a minute: RMS gives up and gives the place back', async () => {
    const iiko = new RecordedIiko({ [REPORT]: NEVER });

    const problem = problemOf(read(iiko, { answerTimeoutMs: 30_000 }));
    await vi.advanceTimersByTimeAsync(30_000);

    expect(await problem).toBe('till_unavailable');
    expect(iiko.errands).toEqual([LOG_IN, LIST, REPORT, LOG_OUT]);
  });

  test('a logout that fails is reported, but what was read is not lost', async () => {
    const onPlaceLost = vi.fn<(error: unknown) => void>();
    const iiko = new RecordedIiko({ [LOG_OUT]: () => text('product == null', 500) });

    expect(await read(iiko, { onPlaceLost })).toHaveLength(2);
    expect(onPlaceLost).toHaveBeenCalledOnce();
  });
});

describe('a token that has ended', () => {
  const EXPIRED = () => text('Token is expired or invalid', 401);

  test('costs one more login, and the question is repeated', async () => {
    let refusals = 0;
    const iiko = new RecordedIiko({
      [LIST]: () => {
        refusals += 1;
        return refusals === 1 ? EXPIRED() : json(SHIFT_LIST);
      },
    });

    expect(await read(iiko)).toHaveLength(2);
    expect(iiko.errands).toEqual([LOG_IN, LIST, LOG_IN, LIST, REPORT, REPORT, LOG_OUT]);
  });

  test('a till that refuses every token is asked to log in only twice', async () => {
    const iiko = new RecordedIiko({ [LIST]: EXPIRED });

    expect(await problemOf(read(iiko))).toBe('till_answer_wrong');
    expect(iiko.errands).toEqual([LOG_IN, LIST, LOG_IN, LIST, LOG_OUT]);
  });

  test('at the logout there is nothing left to give back', async () => {
    const onPlaceLost = vi.fn<(error: unknown) => void>();

    await read(new RecordedIiko({ [LOG_OUT]: EXPIRED }), { onPlaceLost });

    expect(onPlaceLost).not.toHaveBeenCalled();
  });
});

describe('a stop in the middle of a visit', () => {
  test('breaks the question off at once and gives the place back', async () => {
    const stop = new AbortController();
    const iiko = new RecordedIiko({ [REPORT]: NEVER });
    const reading = read(iiko, {}, stop.signal).catch((error: unknown) => error);
    await vi.waitFor(() => expect(iiko.errands).toContain(REPORT));

    stop.abort();

    await reading;
    expect(iiko.errands).toEqual([LOG_IN, LIST, REPORT, LOG_OUT]);
  });

  test('during the login: waits a moment for the token, otherwise its place would stay taken', async () => {
    const stop = new AbortController();
    const { promise: token, resolve } = Promise.withResolvers<Response>();
    const iiko = new RecordedIiko({ [LOG_IN]: () => token });
    const reading = read(iiko, {}, stop.signal).catch((error: unknown) => error);

    stop.abort();
    resolve(text(TOKEN));

    await reading;
    expect(iiko.errands).toEqual([LOG_IN, LOG_OUT]);
  });

  test('a till that hangs does not hold the stop up', async () => {
    const stop = new AbortController();
    const iiko = new RecordedIiko({ [REPORT]: NEVER, [LOG_OUT]: NEVER });
    const onEnd = vi.fn<() => void>();
    void read(iiko, {}, stop.signal).then(onEnd, onEnd);
    await vi.waitFor(() => expect(iiko.errands).toContain(REPORT));

    stop.abort();
    await vi.advanceTimersByTimeAsync(2_000);

    expect(onEnd).toHaveBeenCalled();
  });
});
