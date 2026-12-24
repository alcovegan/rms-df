import { randomUUID } from 'node:crypto';

import { connectTill } from '../../support/exchange.js';
import { expect, shareSystem, test } from '../../support/fixtures.js';
import { parseObjects } from '../../support/json.js';
import { ShiftsApi } from '../../support/shifts-api.js';
import {
  rowsOf,
  salesReport,
  sha1,
  type TillAnswer,
  type TrainingTill,
} from '../../support/training-till.js';
import { line, nextDay, receipt, tillDay, trainingShift } from '../../support/training-shifts.js';
import { waitFor } from '../../support/waiting.js';

/**
 * The training till as iiko would look from outside: docs/research/iiko-wire-format.md. One system with nothing but
 * defaults. After its first poll RMS leaves the till alone for five minutes, so the only place and the journal belong
 * to the scenarios.
 */
const NO_FREE_PLACE = 'License enhancement is required: no connections available for module';
const EXPIRED_TOKEN = 'Token is expired or invalid';
const LIST_PATH = '/resto/api/v2/cashshifts/list';
const LIST_FIELDS = [
  'acceptDate', 'cashDiff', 'cashRegNumber', 'cashRegSerial', 'cashRemain', 'closeDate', 'conception', 'fiscalNumber',
  'id', 'managerId', 'openDate', 'payIn', 'payIncome', 'payOrders', 'payOut', 'pointOfSale', 'responsibleUser',
  'salesCard', 'salesCash', 'salesCredit', 'sessionNumber', 'sessionStartCash', 'sessionStatus', 'sumWriteoffOrders',
]; // prettier-ignore
const SHIFT_FIELDS = ['OpenDate.Typed', 'SessionNum'];
const TOTALS = ['UniqOrderId', 'DishAmountInt', 'DishDiscountSumInt'];
/** iiko checks tokens from time to time, so an expired one may live a few seconds longer. */
const EXPIRY_TIMEOUT_MS = 10_000;
const DEFAULT_RECEIPTS = 12;
const DEFAULT_RECEIPTS_WITHOUT_NUMBER = 2;

test.describe.configure({ mode: 'default', timeout: 60_000 });

const runningSystem = shareSystem();
let till: TrainingTill;

test.beforeAll(async ({ checkout }) => {
  till = connectTill(runningSystem().ports, checkout.directory);
  await till.waitForFirstPollOfRms();
});

function ascending(numbers: readonly unknown[]): number[] {
  return numbers.map(Number).toSorted((one, other) => one - other);
}

/** Errors of iiko are plain text, never JSON. */
function expectRefusal(answer: TillAnswer, status: number, text = ''): void {
  expect(answer).toMatchObject({ status, contentType: 'text/plain' });
  expect(answer.text).toContain(text);
}

async function expectPlaceIsFree(): Promise<void> {
  await till.logOut(await till.takePlace());
}

test('without any settings RMS shows the shift that the training till starts with', async () => {
  const api = new ShiftsApi(runningSystem().ports.server);
  await api.waitForState('ok');
  const { shifts } = await api.read();

  expect(shifts).toHaveLength(1);
  const [shift] = shifts;
  // The day may change between the start of the till and this line.
  expect([tillDay(-1), tillDay(-2)]).toContain(shift?.accountingDay);
  expect(shift?.closedAt).not.toBeNull();
  expect(shift?.receiptCount).toBe(DEFAULT_RECEIPTS);
  expect(Number(shift?.total)).toBeGreaterThan(0);

  const report = salesReport({
    groupBy: ['OrderNum'],
    aggregates: ['UniqOrderId'],
    from: shift?.accountingDay ?? '',
    to: nextDay(shift?.accountingDay ?? ''),
  });
  const rows = await till.withPlace(async (token) => rowsOf(await till.reportSales(token, report)));
  expect(rows.filter((row) => row['OrderNum'] === null)).toEqual([
    { OrderNum: null, UniqOrderId: DEFAULT_RECEIPTS_WITHOUT_NUMBER },
  ]);
});

test.describe('login', () => {
  test.beforeEach(() => till.reset());

  test('the answer is a bare token, also as a cookie, and the token opens the data', async () => {
    const answer = await till.logIn();

    expect(answer).toMatchObject({ status: 200, contentType: 'text/plain' });
    expect(answer.text).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
    expect(answer.cookies.some((cookie) => cookie.startsWith(`key=${answer.text}`))).toBe(true);
    expect((await till.listShifts(answer.text, tillDay(), tillDay())).status).toBe(200);
    await till.logOut(answer.text);
  });

  test('a wrong login or password is refused and takes no place', async () => {
    const wrong = 'Неверный логин или пароль';
    expectRefusal(await till.logIn({ password: 'wrong' }), 401, wrong);
    expectRefusal(await till.logIn({ login: 'nobody' }), 401, wrong);
    // The password itself instead of its hash.
    const { login, password } = till.access;
    expectRefusal(await till.ask('POST', '/resto/api/auth', { form: { login, pass: password } }), 401);

    await expectPlaceIsFree();
  });

  test('a login or a hash that is missing is named', async () => {
    const pass = sha1(till.access.password);

    expectRefusal(await till.ask('POST', '/resto/api/auth', { form: { pass } }), 401, 'Не указан логин');
    expectRefusal(
      await till.ask('POST', '/resto/api/auth', { form: { login: till.access.login } }),
      401,
      'Не указан hash пароля',
    );
  });

  for (const method of ['GET', 'POST']) {
    test(`the old way, ${method} with the password in the address, is refused and takes no place`, async () => {
      const query = new URLSearchParams({ login: till.access.login, pass: sha1(till.access.password) });

      const answer = await till.ask(method, `/resto/api/auth?${query.toString()}`);

      expect(answer.status).toBeGreaterThanOrEqual(400);
      expect(answer.status).toBeLessThan(500);
      expect(answer.contentType).toBe('text/plain');
      expect(answer.cookies).toEqual([]);
      await expectPlaceIsFree();
    });
  }

  test('a repeated licenseRequestId returns the same token and takes no second place', async () => {
    const requestId = randomUUID();
    const first = await till.takePlace(requestId);

    expect(await till.takePlace(requestId)).toBe(first);
    expect(await till.tryToTakePlace(), 'the only place is taken').toBeUndefined();

    await till.logOut(first);
    await expectPlaceIsFree();
  });

  // RMS keeps its licenseRequestId for ever, so a dead token under it would lock RMS out.
  test('after a logout the same licenseRequestId gives a token that works', async () => {
    const requestId = randomUUID();
    await till.logOut(await till.takePlace(requestId));

    const token = await till.takePlace(requestId);

    expect((await till.listShifts(token, tillDay(), tillDay())).status).toBe(200);
    await till.logOut(token);
  });

  test('a licenseRequestId that is not a UUID is refused', async () => {
    expectRefusal(await till.logIn({ requestId: 'not-a-uuid' }), 400, 'Invalid UUID string: not-a-uuid');
  });
});

test.describe('places', () => {
  test.beforeEach(() => till.reset());

  test('without a free place a login is refused with 403 and the text of iiko, a logout frees a place', async () => {
    await till.configure({ licensePlaces: 2 });
    const first = await till.takePlace();
    const second = await till.takePlace();
    expect(second).not.toBe(first);

    const refused = await till.logIn();
    expectRefusal(refused, 403, NO_FREE_PLACE);
    expect(refused.cookies).toEqual([]);

    expect(await till.logOut(first)).toMatchObject({ status: 200, contentType: 'text/plain' });
    const third = await till.takePlace();
    expect(await till.tryToTakePlace()).toBeUndefined();

    await till.logOut(second);
    await till.logOut(third);
  });

  for (const method of ['GET', 'POST'] as const) {
    test(`${method} logout ends the token`, async () => {
      const token = await till.takePlace();

      const answer = await till.logOut(token, method);

      expect(answer).toMatchObject({ status: 200, contentType: 'text/plain' });
      expect(answer.text).toContain('Connection released: ');
      expectRefusal(await till.listShifts(token, tillDay(), tillDay()), 401, EXPIRED_TOKEN);
      await expectPlaceIsFree();
    });
  }

  test('a token expires however often it is used, and then its place is free', async () => {
    const lifetimeMs = 2_000;
    await till.configure({ tokenLifetimeSeconds: lifetimeMs / 1_000 });
    const takenAt = performance.now();
    const token = await till.takePlace();
    expect((await till.listShifts(token, tillDay(), tillDay())).status).toBe(200);

    const refused = await waitFor('the token expires', EXPIRY_TIMEOUT_MS, async () => {
      const answer = await till.listShifts(token, tillDay(), tillDay());
      return answer.status === 200 ? undefined : answer;
    });

    expect(performance.now() - takenAt).toBeGreaterThanOrEqual(lifetimeMs);
    expectRefusal(refused, 401, EXPIRED_TOKEN);
    await expectPlaceIsFree();
  });

  test('without a cookie, with an unknown token or with a token in the address there is no data', async () => {
    const query = `openDateFrom=${tillDay()}&openDateTo=${tillDay()}&status=ANY`;
    await till.withPlace(async (token) => {
      expectRefusal(await till.ask('GET', `${LIST_PATH}?${query}`), 401);
      expectRefusal(await till.ask('GET', `${LIST_PATH}?${query}&key=${token}`), 401);
      expectRefusal(await till.listShifts(randomUUID(), tillDay(), tillDay()), 401, EXPIRED_TOKEN);
      const report = salesReport({ groupBy: SHIFT_FIELDS, aggregates: TOTALS, from: tillDay(), to: tillDay(1) });
      expectRefusal(await till.reportSales(randomUUID(), report), 401, EXPIRED_TOKEN);
    });
  });
});

test.describe('list of shifts', () => {
  test.beforeEach(() => till.reset());

  test('a bare list with exactly the documented fields, numbers as numbers and times without a zone', async () => {
    const closed = trainingShift({ openedAt: `${tillDay(-1)}T09:56:32.93`, closedAt: `${tillDay(-1)}T22:28:18` });
    const open = trainingShift({ accountingDay: tillDay(), openedAt: `${tillDay()}T00:00:51`, closedAt: null });
    await till.putShifts(closed, open);

    const answer = await till.withPlace((token) => till.listShifts(token, tillDay(-1), tillDay()));

    expect(answer).toMatchObject({ status: 200, contentType: 'application/json' });
    const rows = parseObjects(answer.text);
    expect(rows).toHaveLength(2);
    // iiko says neither the accounting day nor the number of receipts here, and the training till must not help.
    for (const row of rows) expect(Object.keys(row).toSorted()).toEqual(LIST_FIELDS);
    expect(rows.find((row) => row['sessionNumber'] === closed.number)).toMatchObject({
      openDate: closed.openedAt,
      closeDate: closed.closedAt,
      acceptDate: null,
      payOrders: 1500.5,
      sessionStatus: expect.stringMatching(/^(CLOSED|UNACCEPTED)$/) as unknown,
    });
    expect(rows.find((row) => row['sessionNumber'] === open.number)).toMatchObject({
      openDate: open.openedAt,
      closeDate: null,
      sessionStatus: 'OPEN',
    });
  });

  test('a shift keeps its id when it is corrected, another shift has another one', async () => {
    const shift = trainingShift();
    const sameNumber = trainingShift({ number: shift.number, accountingDay: tillDay(-2) });
    const readIds = () =>
      till.withPlace(async (token) => {
        const rows = parseObjects((await till.listShifts(token, tillDay(-2), tillDay())).text);
        return rows.toSorted((one, other) => String(one['openDate']).localeCompare(String(other['openDate']))).map((row) => row['id']);
      });
    await till.putShifts(shift, sameNumber);
    const before = await readIds();

    await till.putShifts(sameNumber, { ...shift, closedAt: null, receipts: [] });

    expect(new Set(before).size).toBe(2);
    expect(await readIds()).toEqual(before);
  });

  test('the period goes by the time of opening and includes both days', async () => {
    const [first, second, third] = [-3, -2, -1].map((day) => trainingShift({ accountingDay: tillDay(day) }));
    // Opened late in the evening, so it belongs to the next accounting day.
    const late = trainingShift({ accountingDay: tillDay(-1), openedAt: `${tillDay(-2)}T23:30:00` });
    await till.putShifts(...[first, second, third, late].filter((shift) => shift !== undefined));
    const numbers = async (from: string, to: string) =>
      till.withPlace(async (token) =>
        ascending(parseObjects((await till.listShifts(token, from, to)).text).map((row) => row['sessionNumber'])),
      );

    expect(await numbers(tillDay(-3), tillDay(-2))).toEqual([first?.number, second?.number, late.number]);
    expect(await numbers(tillDay(-1), tillDay(-1))).toEqual([third?.number]);
    expect(await numbers(tillDay(-9), tillDay(-8))).toEqual([]);
  });

  test('the status is required and chooses open or closed shifts', async () => {
    const closed = trainingShift();
    const open = trainingShift({ closedAt: null });
    await till.putShifts(closed, open);

    await till.withPlace(async (token) => {
      const numbers = async (status: string) =>
        parseObjects((await till.listShifts(token, tillDay(-1), tillDay(), status)).text).map((row) => row['sessionNumber']);
      expect(await numbers('OPEN')).toEqual([open.number]);
      expect(await numbers('CLOSED')).toEqual([closed.number]);
      const query = `openDateFrom=${tillDay(-1)}&openDateTo=${tillDay()}`;
      expectRefusal(await till.ask('GET', `${LIST_PATH}?${query}`, { token }), 400);
    });
  });
});

test.describe('report of sales', () => {
  test.beforeEach(() => till.reset());

  test('rows are flat, sums are exact numbers, a missing receipt number is null and joins receipts', async () => {
    const shift = trainingShift({
      receipts: [
        receipt(1, line('Кофе', '0.1'), line('Кофе', '0.2'), line('Торт', '350.55', '0.35')),
        receipt(null, line('Кофе', '0.1')),
        receipt(null, line('Кофе', '0.7', '2')),
      ],
    });
    await till.putShifts(shift);
    const report = salesReport({
      groupBy: ['OpenDate.Typed', 'SessionNum', 'OrderNum', 'DishCode', 'DishName'],
      aggregates: TOTALS,
      from: tillDay(-1),
      to: tillDay(),
    });

    const answer = await till.withPlace((token) => till.reportSales(token, report));

    expect(answer).toMatchObject({ status: 200, contentType: 'application/json' });
    const common = { 'OpenDate.Typed': shift.accountingDay, SessionNum: shift.number };
    const coffee = { DishCode: 'code Кофе', DishName: 'Кофе' };
    const cake = { DishCode: 'code Торт', DishName: 'Торт' };
    const expected = [
      { ...common, ...coffee, OrderNum: 1, UniqOrderId: 1, DishAmountInt: 2, DishDiscountSumInt: 0.3 },
      { ...common, ...cake, OrderNum: 1, UniqOrderId: 1, DishAmountInt: 0.35, DishDiscountSumInt: 350.55 },
      // Two receipts and one row: that is why nobody can count receipts by their numbers.
      { ...common, ...coffee, OrderNum: null, UniqOrderId: 2, DishAmountInt: 3, DishDiscountSumInt: 0.8 },
    ];
    const rows = rowsOf(answer);
    expect(rows).toHaveLength(expected.length);
    expect(rows).toEqual(expect.arrayContaining(expected));
    expect(JSON.parse(answer.text)).toMatchObject({ summary: [] });
  });

  test('receipts are counted once per shift, whatever is in them', async () => {
    const shift = trainingShift({
      receipts: [
        receipt(1, line('Кофе', '100'), line('Торт', '200')),
        receipt(null, line('Кофе', '100')),
        receipt(null, line('Кофе', '100')),
      ],
    });
    await till.putShifts(shift);
    const report = salesReport({ groupBy: SHIFT_FIELDS, aggregates: TOTALS, from: tillDay(-1), to: tillDay() });

    const rows = await till.withPlace(async (token) => rowsOf(await till.reportSales(token, report)));

    expect(rows).toEqual([
      {
        'OpenDate.Typed': shift.accountingDay,
        SessionNum: shift.number,
        UniqOrderId: 3,
        DishAmountInt: 4,
        DishDiscountSumInt: 500,
      },
    ]);
  });

  test('the period goes by the accounting day and leaves out its last day; an open shift is in the report', async () => {
    const yesterday = trainingShift();
    const today = trainingShift({ accountingDay: tillDay(), openedAt: `${tillDay(-1)}T23:30:00`, closedAt: null });
    await till.putShifts(yesterday, today);
    const numbers = (from: string, to: string) =>
      till.withPlace(async (token) => {
        const report = salesReport({ groupBy: SHIFT_FIELDS, aggregates: TOTALS, from, to });
        return rowsOf(await till.reportSales(token, report)).map((row) => row['SessionNum']);
      });

    expect(await numbers(tillDay(-1), tillDay())).toEqual([yesterday.number]);
    expect(await numbers(tillDay(), tillDay(1))).toEqual([today.number]);
  });

  test('filters by shift number and by deleted receipts work as documented', async () => {
    const [first, second] = [trainingShift(), trainingShift()];
    await till.putShifts(first, second);

    await till.withPlace(async (token) => {
      const numbers = async (filters: Record<string, unknown>) => {
        const question = { groupBy: ['SessionNum'], aggregates: TOTALS, from: tillDay(-1), to: tillDay(), filters };
        return ascending(rowsOf(await till.reportSales(token, salesReport(question))).map((row) => row['SessionNum']));
      };
      const range = { filterType: 'Range', from: first.number, to: second.number };
      expect(await numbers({ SessionNum: range }), 'the upper end is outside').toEqual([first.number]);
      expect(await numbers({ SessionNum: { ...range, includeHigh: true } })).toEqual([first.number, second.number]);
      expect(await numbers({ OrderDeleted: { filterType: 'IncludeValues', values: ['DELETED'] } })).toEqual([]);
      const deletedLines = ['DELETED_WITH_WRITEOFF', 'DELETED_WITHOUT_WRITEOFF'];
      const withoutDeleted = { DeletedWithWriteoff: { filterType: 'ExcludeValues', values: deletedLines } };
      expect(await numbers(withoutDeleted)).toEqual([first.number, second.number]);
    });
  });

  const question = { groupBy: SHIFT_FIELDS, aggregates: TOTALS };
  const lastDays = { from: tillDay(-1), to: tillDay() };
  const wrongReports = {
    'an unknown field': salesReport({ ...question, ...lastDays, groupBy: ['SessionNum', 'ScenarioField'] }),
    'no filter by date': { ...salesReport({ ...question, ...lastDays }), filters: {} },
    'a period of two months': salesReport({ ...question, from: tillDay(-62), to: tillDay() }),
    'another kind of report': { ...salesReport({ ...question, ...lastDays }), reportType: 'TRANSACTIONS' },
  };
  for (const [what, body] of Object.entries(wrongReports)) {
    test(`${what} is refused with 400 and plain text`, async () => {
      await till.withPlace(async (token) => {
        const answer = await till.reportSales(token, body);
        expectRefusal(answer, 400);
        expect(answer.text.trim()).not.toBe('');
        expect(answer.text).not.toMatch(/^\s*[{<]/);
      });
    });
  }

  test('a period of four weeks is accepted', async () => {
    const report = salesReport({ ...question, from: tillDay(-27), to: tillDay(1) });

    expect((await till.withPlace((token) => till.reportSales(token, report))).status).toBe(200);
  });
});

test.describe('pace', () => {
  test.beforeEach(() => till.reset());

  test('requests for data are answered one after another, a second one waits', async () => {
    const delayMs = 500;
    const report = salesReport({ groupBy: SHIFT_FIELDS, aggregates: TOTALS, from: tillDay(-1), to: tillDay() });
    await till.putShifts(trainingShift());

    await till.withPlace(async (token) => {
      await till.configure({ responseDelayMs: delayMs });
      await till.forgetRequests();
      const startedAt = performance.now();
      const finish = async (answer: Promise<TillAnswer>) => {
        expect((await answer).status).toBe(200);
        return performance.now() - startedAt;
      };
      const finishedAfter = await Promise.all([
        finish(till.listShifts(token, tillDay(-1), tillDay())),
        finish(till.reportSales(token, report)),
        finish(till.listShifts(token, tillDay(-1), tillDay())),
      ]);

      const [first = 0, second = 0, third = 0] = finishedAfter.toSorted((one, other) => one - other);
      expect(first).toBeGreaterThanOrEqual(delayMs * 0.9);
      expect(second - first).toBeGreaterThanOrEqual(delayMs * 0.8);
      expect(third - second).toBeGreaterThanOrEqual(delayMs * 0.8);
    });

    // The journal shows such a client: the next request has arrived before the previous one was answered.
    const [first, second] = (await till.requests()).filter(({ path }) => path.startsWith('/resto/api/v2/'));
    expect(second?.startedAt).toBeLessThan(first?.finishedAt ?? 0);
  });

  test('the journal names the requests of the iiko side in order and can be emptied', async () => {
    await till.logIn({ password: 'wrong' });
    await till.withPlace((token) => till.listShifts(token, tillDay(), tillDay()));

    const journal = await till.requests();

    expect(journal.map(({ method, path, status }) => [method, path.split('?')[0], status])).toEqual([
      ['POST', '/resto/api/auth', 401],
      ['POST', '/resto/api/auth', 200],
      ['GET', LIST_PATH, 200],
      ['POST', '/resto/api/logout', 200],
    ]);
    for (const { startedAt, finishedAt } of journal) expect(finishedAt).toBeGreaterThanOrEqual(startedAt);
    await till.forgetRequests();
    expect(await till.requests()).toEqual([]);
  });

  test('sales arrive later than the shift itself', async () => {
    const shift = trainingShift();
    const report = salesReport({ groupBy: SHIFT_FIELDS, aggregates: TOTALS, from: tillDay(-1), to: tillDay() });
    await till.configure({ salesDelaySeconds: 2 });
    await till.putShifts(shift);

    await till.withPlace(async (token) => {
      const list = await till.listShifts(token, tillDay(-1), tillDay());
      expect(parseObjects(list.text).map((row) => row['sessionNumber'])).toEqual([shift.number]);
      expect(rowsOf(await till.reportSales(token, report))).toEqual([]);

      const rows = await waitFor('the sales arrive', EXPIRY_TIMEOUT_MS, async () => {
        const arrived = rowsOf(await till.reportSales(token, report));
        return arrived.length > 0 ? arrived : undefined;
      });
      expect(rows).toMatchObject([{ SessionNum: shift.number, UniqOrderId: 2, DishDiscountSumInt: 1500.5 }]);
    });
  });
});
