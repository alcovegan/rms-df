import { dumpDatabase, readTables } from '../../support/database.js';
import { POLL_SECONDS, shareExchange } from '../../support/exchange.js';
import { expect, test } from '../../support/fixtures.js';
import { parseUtcTime } from '../../support/status-api.js';
import type { LineRecord } from '../../support/till-line.js';
import {
  line,
  momentOf,
  newShiftNumber,
  nextDay,
  plainAmount,
  receipt,
  tillDay,
  tillTime,
  trainingShift,
} from '../../support/training-shifts.js';
import { waitFor } from '../../support/waiting.js';

/** RMS asks its training till every second. The scenarios share the system, each of them works with shifts of its own. */
const HOUR_MS = 3_600_000;
const SEVERAL_POLLS = 2;
const POLLS_TIMEOUT_MS = 40_000;

test.describe.configure({ mode: 'default', timeout: 90_000 });

const exchange = shareExchange();

test.describe('what RMS shows', () => {
  test('a shift appears by itself: number, day, times, receipts and total', async () => {
    const { till, api } = exchange();
    const shift = trainingShift();

    await till.putShifts(shift);
    const shown = await api.waitForShift(shift.number);

    expect(shown).toMatchObject({ number: shift.number, accountingDay: shift.accountingDay, receiptCount: 2 });
    expect(plainAmount(shown.total)).toBe('1500.5');
    // iiko prints local times without a zone, the API of RMS speaks UTC.
    expect(parseUtcTime(shown.openedAt)).toBe(momentOf(shift.openedAt));
    expect(parseUtcTime(shown.closedAt)).toBe(momentOf(shift.closedAt ?? ''));
    const { state, lastSuccessAt, nextAttemptAt } = await api.waitForState('ok');
    expect(state).toBe('ok');
    expect(Math.abs(Date.now() - parseUtcTime(lastSuccessAt))).toBeLessThan(POLLS_TIMEOUT_MS);
    expect(parseUtcTime(nextAttemptAt)).toBeGreaterThan(parseUtcTime(lastSuccessAt));
  });

  test('the accounting day comes from the till, not from the time of opening', async () => {
    const { till, api } = exchange();
    const lateYesterday = trainingShift({ accountingDay: tillDay(), openedAt: `${tillDay(-1)}T23:30:00`, closedAt: null });
    // The day after tomorrow must be outside of the question about sales, and tomorrow inside.
    const openedAt = tillTime(-HOUR_MS);
    const forTomorrow = trainingShift({ accountingDay: nextDay(openedAt.slice(0, 10)), openedAt, closedAt: null });

    await till.putShifts(lateYesterday, forTomorrow);

    for (const { number, accountingDay } of [lateYesterday, forTomorrow]) {
      const shown = await api.waitForShift(number, 'has its sales', ({ receiptCount }) => receiptCount === 2);
      expect(shown.accountingDay).toBe(accountingDay);
      expect(plainAmount(shown.total)).toBe('1500.5');
    }
  });

  test('receipts without a number are counted one by one, also with the same dish', async () => {
    const { till, api } = exchange();
    const coffee = line('Кофе', '150');
    const shift = trainingShift({
      receipts: [receipt(1, coffee), receipt(null, coffee), receipt(null, coffee), receipt(null, coffee), receipt(2, coffee)],
    });

    await till.putShifts(shift);
    const shown = await api.waitForShift(shift.number);

    expect(shown.receiptCount).toBe(5);
    expect(plainAmount(shown.total)).toBe('750');
  });

  test('a shift that has only receipts without a number is complete too', async () => {
    const { till, api } = exchange();
    const shift = trainingShift({ receipts: [receipt(null, line('Чай', '90')), receipt(null, line('Торт', '310.4'))] });

    await till.putShifts(shift);
    const shown = await api.waitForShift(shift.number);

    expect(shown.receiptCount).toBe(2);
    expect(plainAmount(shown.total)).toBe('400.4');
  });

  test('many lines add up to the exact sum', async () => {
    const { till, api } = exchange();
    // Different dishes in different receipts, so the till cannot add the lines up for RMS.
    const cheap = Array.from({ length: 40 }, (_, index) =>
      receipt(index + 1, line(`Соус ${index}`, '0.1'), line(`Сахар ${index}`, '0.2', '0.35')),
    );
    const large = receipt(41, line('Банкет', '1234567.89'), line('Скидка', '-0.07'));
    const shift = trainingShift({ receipts: [...cheap, large] });

    await till.putShifts(shift);
    const shown = await api.waitForShift(shift.number);

    // 40 × 0.1 + 40 × 0.2 + 1 234 567.89 − 0.07
    expect(plainAmount(shown.total)).toBe('1234579.82');
    expect(shown.receiptCount).toBe(41);
  });

  // The list of iiko says no accounting day, the report says no id: only the number and the days join them.
  test('a number repeats a few days later, and every shift keeps its own receipts; the newest comes first', async () => {
    const { till, api } = exchange();
    const number = newShiftNumber();
    const sixDaysAgo = trainingShift({ number, accountingDay: tillDay(-6), receipts: [receipt(1, line('Суп', '100'))] });
    const fourDaysAgo = trainingShift({ accountingDay: tillDay(-4) });
    const twoDaysAgo = trainingShift({
      number,
      accountingDay: tillDay(-2),
      receipts: [receipt(1, line('Суп', '100')), receipt(2, line('Суп', '20')), receipt(3, line('Суп', '3'))],
    });
    const numbers = [number, fourDaysAgo.number];

    await till.putShifts(sixDaysAgo, twoDaysAgo, fourDaysAgo);
    const shown = await waitFor('all three shifts', POLLS_TIMEOUT_MS, async () => {
      const found = (await api.read()).shifts.filter((shift) => numbers.includes(shift.number));
      return found.length >= 3 ? found : undefined;
    });

    expect(shown.map(({ accountingDay, receiptCount, total }) => [accountingDay, receiptCount, plainAmount(total)])).toEqual([
      [twoDaysAgo.accountingDay, 3, '123'],
      [fourDaysAgo.accountingDay, 2, '1500.5'],
      [sixDaysAgo.accountingDay, 1, '100'],
    ]);
    expect(new Set(shown.map(({ id }) => id)).size).toBe(3);
  });
});

test.describe('the same shift again', () => {
  function countRows(): Map<string, number> {
    const tables = readTables(exchange().system.databaseContainer);
    return new Map(Object.entries(tables).map(([name, rows]) => [name, rows.length]));
  }

  /** Tables that grow although nothing changes in the till, for example a list of attempts. */
  async function findJournals(): Promise<Set<string>> {
    const before = countRows();
    await exchange().api.waitForSuccesses(SEVERAL_POLLS);
    return new Set([...countRows()].filter(([name, count]) => count !== before.get(name)).map(([name]) => name));
  }

  test('loaded many times it stays one shift, and nothing is written twice', async () => {
    const { till, api } = exchange();
    const shift = trainingShift();
    await api.waitForSuccesses();
    const journals = await findJournals();
    await till.putShifts(shift);
    const first = await api.waitForShift(shift.number);
    const rows = countRows();

    await api.waitForSuccesses(SEVERAL_POLLS);

    expect(await api.shiftsWithNumber(shift.number)).toEqual([first]);
    const written = [...countRows()].filter(([name, count]) => !journals.has(name) && count !== rows.get(name));
    expect(written, 'tables that have got more rows from the same shift').toEqual([]);
  });

  test('a corrected shift shows the new numbers in place of the old ones, and the old version is kept', async () => {
    const { till, api, system } = exchange();
    const mistake = `Ошибка кассира ${newShiftNumber()}`;
    const shift = trainingShift({
      receipts: [receipt(1, line('Борщ', '450')), receipt(2, line('Борщ', '450')), receipt(null, line(mistake, '99.9'))],
    });
    await till.putShifts(shift);
    const before = await api.waitForShift(shift.number);
    expect([before.receiptCount, plainAmount(before.total)]).toEqual([3, '999.9']);

    await till.putShifts({ ...shift, receipts: [receipt(1, line('Борщ', '450')), receipt(2, line('Борщ', '405'))] });
    const after = await api.waitForShift(shift.number, 'is corrected', ({ total }) => plainAmount(total) !== '999.9');

    expect([after.receiptCount, plainAmount(after.total)]).toEqual([2, '855']);
    expect(after.id, 'it is still the same shift').toBe(before.id);
    expect(await api.shiftsWithNumber(shift.number)).toHaveLength(1);
    expect(dumpDatabase(system.databaseContainer), 'the earlier version, docs/adr/0005').toContain(mistake);
  });

  test('another dish for the same money is a correction as well', async () => {
    const { till, api, system } = exchange();
    const [wrongDish, rightDish] = [`Не то блюдо ${newShiftNumber()}`, `То блюдо ${newShiftNumber()}`];
    const shift = trainingShift({ receipts: [receipt(1, line(wrongDish, '300'))] });
    await till.putShifts(shift);
    await api.waitForShift(shift.number);

    await till.putShifts({ ...shift, receipts: [receipt(1, line(rightDish, '300'))] });
    await api.waitForSuccesses();

    const dump = dumpDatabase(system.databaseContainer);
    expect(dump, 'the sale lines of the new version').toContain(rightDish);
    expect(dump, 'the sale lines of the earlier version').toContain(wrongDish);
    expect(await api.shiftsWithNumber(shift.number)).toMatchObject([{ receiptCount: 1 }]);
  });
});

test.describe('a shift that is still going on', () => {
  test('an open shift is shown, grows and closes', async () => {
    const { till, api } = exchange();
    const day = tillDay(-1);
    const open = trainingShift({ closedAt: null, receipts: [receipt(1, line('Плов', '520'))] });
    await till.putShifts(open);
    const first = await api.waitForShift(open.number);
    expect(first).toMatchObject({ closedAt: null, receiptCount: 1 });

    const second = { ...open, receipts: [...open.receipts, receipt(null, line('Плов', '520'))] };
    await till.putShifts(second);
    const grown = await api.waitForShift(open.number, 'has two receipts', ({ receiptCount }) => receiptCount === 2);
    expect(grown).toMatchObject({ id: first.id, closedAt: null });

    // Nothing but the time of closing is new.
    await till.putShifts({ ...second, closedAt: `${day}T23:15:00` });
    const closed = await api.waitForShift(open.number, 'is closed', ({ closedAt }) => closedAt !== null);
    expect(closed).toMatchObject({ id: first.id, receiptCount: 2 });
    expect(parseUtcTime(closed.closedAt)).toBe(momentOf(`${day}T23:15:00`));
    expect(plainAmount(closed.total)).toBe('1040');
  });

  test('sales that arrive after the closed shift are added to it', async () => {
    const { till, api } = exchange();
    const shift = trainingShift();
    await till.configure({ salesDelaySeconds: 4 * POLL_SECONDS });

    await till.putShifts(shift);
    // The till names the shift at once, and there is nothing sold in it yet.
    const empty = await api.waitForShift(shift.number);
    expect([empty.receiptCount, plainAmount(empty.total)]).toEqual([0, '0']);

    const full = await api.waitForShift(shift.number, 'has its sales', ({ receiptCount }) => receiptCount === 2);
    expect(plainAmount(full.total)).toBe('1500.5');
    expect(full).toMatchObject({ id: empty.id, accountingDay: shift.accountingDay });
  });
});

test.describe('manners', () => {
  /** Requests of whole polls: from a login to the logout. */
  async function recordPolls(count: number): Promise<LineRecord[]> {
    const { line: tillLine } = exchange();
    tillLine.forgetRecords();
    return waitFor(`${count} polls that end with a logout`, POLLS_TIMEOUT_MS, () => {
      const records = tillLine.records.filter(({ finishedAt }) => finishedAt !== undefined);
      const isEnough = records.filter(({ errand }) => errand === 'log out').length > count;
      return isEnough ? records.slice(records.findIndex(({ errand }) => errand === 'log in')) : undefined;
    });
  }

  test('there is never a second request at the till, even if a poll lasts longer than the pause', async () => {
    const { till, api } = exchange();
    const shifts = [trainingShift(), trainingShift({ accountingDay: tillDay(-2) }), trainingShift({ accountingDay: tillDay(-3) })];
    await till.putShifts(...shifts);
    await till.configure({ responseDelayMs: 600 * POLL_SECONDS });

    const records = await recordPolls(SEVERAL_POLLS);

    expect(records.filter(({ atOnce }) => atOnce > 1), 'requests that did not wait for the previous one').toEqual([]);
    for (const { number } of shifts) await api.waitForShift(number);
    // What the till itself has seen.
    const journal = await till.requests();
    const overlapping = journal.filter((entry, index) => entry.startedAt < (journal[index - 1]?.finishedAt ?? 0));
    expect(overlapping).toEqual([]);
  });

  test('every poll gives its place back, so another program can work with the till', async () => {
    const { till } = exchange();

    const records = await recordPolls(SEVERAL_POLLS);

    const visits = records.filter(({ errand }) => errand === 'log in' || errand === 'log out');
    for (const [index, { errand, status }] of visits.entries()) {
      expect([errand, status], `visit ${index}`).toEqual([index % 2 === 0 ? 'log in' : 'log out', 200]);
    }
    const token = await waitFor('the only place is free between two polls', POLLS_TIMEOUT_MS, () => till.tryToTakePlace());
    await till.logOut(token);
  });

  test('a token that ends in the middle of a poll costs one more login and nothing else', async () => {
    const { till, api, line: tillLine } = exchange();
    let isRevoked = false;
    await api.waitForState('ok');
    tillLine.forgetRecords();
    tillLine.breakWith(async ({ errand, token }) => {
      if (errand !== 'sales' || isRevoked || token === undefined) return undefined;
      isRevoked = true;
      // The place is free now, and the till answers 401, as after a restart of iiko.
      await till.logOut(token);
      return undefined;
    });
    const shift = trainingShift();
    await till.putShifts(shift);

    const refused = await waitFor('the till refuses the token', POLLS_TIMEOUT_MS, () => {
      const index = tillLine.records.findIndex(({ status }) => status === 401);
      return index >= 0 ? index : undefined;
    });
    const next = await waitFor('RMS asks again', POLLS_TIMEOUT_MS, () => {
      const rest = tillLine.records.slice(refused + 1).filter(({ finishedAt }) => finishedAt !== undefined);
      return rest.some(({ errand }) => errand === 'log out') ? rest : undefined;
    });

    expect(next[0]?.errand).toBe('log in');
    expect(next.filter(({ errand }) => errand === 'log in')).toHaveLength(1);
    expect(next.some(({ errand, status }) => errand === 'sales' && status === 200), 'the request is repeated').toBe(true);
    expect((await api.read()).exchange.state).toBe('ok');
    await api.waitForShift(shift.number);
  });

  test('a till that refuses every token is not stormed with logins', async () => {
    const { till, api, line: tillLine } = exchange();
    await api.waitForState('ok');
    tillLine.breakWith(async ({ errand, token }) => {
      if ((errand === 'shifts' || errand === 'sales') && token !== undefined) await till.logOut(token);
      return undefined;
    });
    tillLine.forgetRecords();

    const { nextAttemptAt } = await api.waitForState(['till_unavailable', 'till_answer_wrong', 'login_refused']);

    expect(nextAttemptAt).not.toBeNull();
    const logins = tillLine.records.filter(({ errand }) => errand === 'log in');
    expect(logins.length, 'a poll that was on its way, then one login and one more').toBeLessThanOrEqual(4);
    tillLine.repair();
    await api.waitForState('ok');
  });
});
