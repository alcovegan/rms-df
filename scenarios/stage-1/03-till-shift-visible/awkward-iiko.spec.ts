import { changedTables, countRows, dumpDatabase, query } from '../../support/database.js';
import { RETRY_SECONDS, shareExchange } from '../../support/exchange.js';
import { expect, test } from '../../support/fixtures.js';
import { findFreePort } from '../../support/ports.js';
import type { ShownShift } from '../../support/shifts-api.js';
import { type IikoShift, SmallIiko } from '../../support/small-iiko.js';
import { parseUtcTime } from '../../support/status-api.js';
import { line, newShiftNumber, plainAmount, receipt, tillDay, trainingShift } from '../../support/training-shifts.js';
import { waitFor } from '../../support/waiting.js';

/**
 * A real iiko promises less than our training till gives: sales vanish, reports round their numbers, some sales belong
 * to no shift. Here RMS works with a small iiko of the scenario that does all this. The last scenarios are about a
 * database that refuses to write.
 */
const TIMEOUT_MS = 30_000;
const PAUSE_TOLERANCE_MS = 300;
/** A log line with all sales of a shift is as bad as no reason at all. */
const MAX_LOG_LINE = 4_000;

test.describe.configure({ mode: 'default', timeout: 90_000 });

const exchange = shareExchange();
let iiko: SmallIiko | undefined;

test.beforeAll(async () => {
  const { till, line: tillLine } = exchange();
  iiko = new SmallIiko(await findFreePort(), till.access);
  await iiko.open();
  tillLine.leadTo(iiko.url);
});

test.beforeEach(() => theIiko().reset());

test.afterAll(() => iiko?.close());

function theIiko(): SmallIiko {
  if (!iiko) throw new Error('The small iiko is not open');
  return iiko;
}

/** Loads the shift and waits until RMS is content with it. */
async function load(shift: IikoShift & { readonly number: number }): Promise<ShownShift> {
  const { api } = exchange();
  theIiko().put(shift);
  const shown = await api.waitForShift(shift.number);
  await api.waitForState('ok');
  return shown;
}

/** Tables that grow although nothing changes in the till, for example a list of attempts. */
let journals: readonly string[] | undefined;

async function findJournals(): Promise<readonly string[]> {
  if (journals) return journals;
  const { api, system } = exchange();
  const before = countRows(system.databaseContainer);
  await api.waitForSuccesses(2);
  journals = changedTables(before, countRows(system.databaseContainer));
  return journals;
}

/** What the programs have printed since the call. */
function listenToLog(): () => string {
  const { system } = exchange();
  const start = system.output.length;
  return () => system.output.slice(start);
}

test.describe('sales that vanish', () => {
  test('while the list still names money, the loaded shift stays and RMS asks again', async () => {
    const { api, line: tillLine } = exchange();
    const shift = trainingShift();
    const other = trainingShift({ accountingDay: tillDay(-2) });
    const before = await load(shift);
    tillLine.forgetRecords();

    theIiko().put({ ...shift, hasLostSales: true }, other);
    const { nextAttemptAt, lastSuccessAt } = await api.waitForState('till_answer_wrong');

    expect(parseUtcTime(nextAttemptAt)).toBeGreaterThan(parseUtcTime(lastSuccessAt));
    await api.waitForShift(other.number, 'is loaded although its neighbour is wrong');
    tillLine.forgetRecords();
    const logins = await waitFor('two more attempts', TIMEOUT_MS, () => {
      const found = tillLine.records.filter(({ errand }) => errand === 'log in');
      return found.length >= 2 ? found : undefined;
    });
    const pause = (logins[1]?.startedAt ?? 0) - (logins[0]?.startedAt ?? 0);
    expect(pause).toBeGreaterThanOrEqual(RETRY_SECONDS * 1_000 - PAUSE_TOLERANCE_MS);
    expect(await api.shiftsWithNumber(shift.number)).toEqual([before]);
    expect((await api.read()).exchange.state).toBe('till_answer_wrong');

    theIiko().put(shift, other);
    await api.waitForState('ok');
    expect(await api.shiftsWithNumber(shift.number)).toEqual([before]);
  });

  test('when the list names no money either, the empty shift is believed', async () => {
    const { api } = exchange();
    const shift = trainingShift();
    const before = await load(shift);

    theIiko().put({ ...shift, hasLostSales: true, payOrders: 0 });

    const shown = await api.waitForShift(shift.number, 'is empty', ({ receiptCount }) => receiptCount === 0);
    expect(plainAmount(shown.total)).toBe('0');
    expect(shown.id).toBe(before.id);
    await api.waitForState('ok');
  });
});

test.describe('reports that do not agree', () => {
  test('a shift with a difference of five kopecks is not saved, all the others are', async () => {
    const { api } = exchange();
    const stored = trainingShift();
    const before = await load(stored);
    const readLog = listenToLog();
    // Two lines may differ by one kopeck, not by five.
    const disagreement = '0.05';
    const wrongNew = trainingShift({ accountingDay: tillDay(-2) });
    const wrongCorrection = { ...stored, receipts: [...stored.receipts, receipt(3, line('Плов', '500'))] };
    const right = trainingShift({ accountingDay: tillDay(-3) });

    theIiko().put({ ...wrongNew, disagreement }, { ...wrongCorrection, disagreement }, right);
    await api.waitForState('till_answer_wrong');

    expect(await api.waitForShift(right.number)).toMatchObject({ receiptCount: 2 });
    expect(await api.shiftsWithNumber(wrongNew.number)).toEqual([]);
    expect(await api.shiftsWithNumber(stored.number)).toEqual([before]);
    expect(readLog(), 'the log names the shift').toMatch(new RegExp(`(?<!\\d)${wrongNew.number}(?!\\d)`));

    theIiko().put(wrongNew, wrongCorrection, right);
    await api.waitForState('ok');
    expect(await api.waitForShift(wrongNew.number)).toMatchObject({ receiptCount: 2 });
    await api.waitForShift(stored.number, 'is corrected', ({ receiptCount }) => receiptCount === 3);
  });

  const smallThings = {
    // 40 × 1.004 is 40.16 in one report and 40 × 1.00 in the other, half a kopeck per line would be 0.20.
    'numbers that are rounded one by one': {
      habits: { roundsEveryNumber: true },
      lines: Array.from({ length: 40 }, (_, index) => line(`Соус ${index}`, '1.004', '0.3334')),
      total: '40',
    },
    'numbers with a binary tail in rows of changing order': {
      habits: { hasTails: true },
      lines: Array.from({ length: 12 }, (_, index) => line(`Блюдо ${index}`, `${401 + index}.17`, '0.35')),
      total: '4880.04',
    },
  };

  for (const [what, { habits, lines, total }] of Object.entries(smallThings)) {
    test(`${what}: the shift is accepted and does not get a new version at every poll`, async () => {
      const { api, system } = exchange();
      const ownRows = await findJournals();
      theIiko().behave(habits);

      const shown = await load(trainingShift({ receipts: lines.map((dish, index) => receipt(index + 1, dish)) }));
      expect(plainAmount(shown.total)).toBe(total);
      await api.waitUntilCalculated();
      const loaded = countRows(system.databaseContainer);
      await api.waitForSuccesses(2);

      const written = changedTables(loaded, countRows(system.databaseContainer));
      expect(written.filter((name) => !ownRows.includes(name)), 'tables with new rows from the same shift').toEqual([]);
      expect(await api.shiftsWithNumber(shown.number)).toEqual([shown]);
      expect((await api.read()).exchange.state).toBe('ok');
    });
  }

  test('sales that fit no shift stop nothing, and the log says how to find them', async () => {
    const { api } = exchange();
    const readLog = listenToLog();
    const shift = trainingShift({ accountingDay: tillDay(-5) });
    const secret = `Тайное блюдо ${newShiftNumber()}`;
    const leftover = { receipts: [receipt(1, line(secret, '7031.77'))], isUnlisted: true };
    const unknown = { ...trainingShift({ number: 90_417 }), ...leftover };

    theIiko().put(
      shift,
      unknown,
      { ...trainingShift(), ...leftover, number: null },
      // The same number, but days later.
      { ...trainingShift({ number: shift.number, accountingDay: tillDay(-2) }), ...leftover },
    );
    const shown = await api.waitForShift(shift.number);
    await api.waitForSuccesses();

    expect(shown.receiptCount).toBe(2);
    expect(plainAmount(shown.total)).toBe('1500.5');
    expect((await api.read()).exchange.state).toBe('ok');
    expect(await api.shiftsWithNumber(unknown.number)).toEqual([]);
    const log = readLog();
    expect(log).toMatch(/(?<!\d)90417(?!\d)/);
    expect(log, 'no names and no sums').not.toMatch(new RegExp(`${secret}|7031[.,]77`));
  });
});

test.describe('versions', () => {
  /** A sum that is nowhere else in the database shows whether a version is still there. */
  const withSum = (shift: IikoShift, sum: string, closedAt: string | null): IikoShift => ({
    ...shift,
    closedAt,
    receipts: [receipt(1, line('Плов', sum))],
  });

  test('an open shift has one version, a closed one gets a new version for every change, also when it is open again', async () => {
    const { api, system } = exchange();
    const shift = trainingShift({ closedAt: null });
    const closedAt = `${shift.accountingDay}T23:00:00`;
    const change = async (sum: string, time: string | null) => {
      theIiko().put(withSum(shift, sum, time));
      await api.waitForShift(shift.number, `has the sum ${sum}`, ({ total }) => plainAmount(total) === sum);
      // The page shows the new sum before the sales are written off again: until then the earlier one stands there.
      await api.waitUntilCalculated();
      const dump = dumpDatabase(system.databaseContainer);
      return (sums: readonly string[]) => sums.filter((one) => dump.includes(one));
    };
    const [first, second, third, fourth, fifth, sixth] = ['7101.13', '7102.13', '7103.13', '7104.13', '7105.13', '7106.13'] as const;

    await change(first, null);
    await change(second, null);
    const whileOpen = await change(third, null);
    expect(whileOpen([first, second, third]), 'new sales are no correction').toEqual([third]);

    await change(fourth, closedAt);
    const corrected = await change(fifth, closedAt);
    expect(corrected([first, second, fourth, fifth]), 'a correction after the closing').toEqual([fourth, fifth]);

    const reopened = await change(sixth, null);
    expect(reopened([fourth, fifth, sixth]), 'opened again').toEqual([fourth, fifth, sixth]);
    const grown = await change('7107.13', null);
    expect(grown([fourth, fifth, sixth, '7107.13']), 'every change since the first closing').toHaveLength(4);
    expect(await api.shiftsWithNumber(shift.number)).toHaveLength(1);
  });
});

test.describe('the database refuses to write', () => {
  interface Refusal {
    readonly begin: (container: string, tables: readonly string[]) => void;
    readonly end: (container: string) => void;
    /** The code and the words of PostgreSQL. */
    readonly reason: readonly RegExp[];
  }

  const refusals: Record<string, Refusal> = {
    'the tables of shifts refuse': {
      begin: (container, tables) => {
        const triggers = tables.map(
          (table) =>
            `create trigger scenario_refusal before insert or update on ${table} for each row execute function scenario_refusal.refuse();`,
        );
        query(
          container,
          `create schema scenario_refusal; create function scenario_refusal.refuse() returns trigger language plpgsql as
           $$ begin raise exception 'the disk of the scenario is full' using errcode = '53100'; end $$; ${triggers.join(' ')}`,
        );
      },
      end: (container) => query(container, 'drop schema if exists scenario_refusal cascade'),
      reason: [/53100/, /the disk of the scenario is full/],
    },
    'the whole database is read-only': {
      begin: (container) => {
        query(container, 'alter system set default_transaction_read_only = on');
        query(container, 'select pg_reload_conf()');
      },
      end: (container) => {
        query(container, 'alter system reset default_transaction_read_only');
        query(container, 'select pg_reload_conf()');
      },
      reason: [/25006/, /read-only transaction/],
    },
  };

  for (const [what, { begin, end, reason }] of Object.entries(refusals)) {
    test(`${what}: RMS says that shifts are not saved, shows the earlier ones and recovers`, async () => {
      const { api, system } = exchange();
      const container = system.databaseContainer;
      await api.waitForState('ok');
      const rows = countRows(container);
      const earlier = trainingShift();
      const before = await load(earlier);
      const tables = changedTables(rows, countRows(container));
      const secret = `Тайное блюдо ${newShiftNumber()}`;
      const lines = Array.from({ length: 200 }, (_, index) => line(`${secret}, ${index}`, '7032.77'));
      const late = trainingShift({ accountingDay: tillDay(-2), receipts: [receipt(1, ...lines)] });
      const readLog = listenToLog();

      try {
        begin(container, tables);
        // Alone, so that it is this shift whose sales could get into the log.
        theIiko().put(late);
        const { lastSuccessAt, nextAttemptAt } = await api.waitForState('not_saved');

        expect(parseUtcTime(nextAttemptAt)).toBeGreaterThan(parseUtcTime(lastSuccessAt));
        expect(await api.shiftsWithNumber(earlier.number)).toEqual([before]);
        expect(await api.shiftsWithNumber(late.number)).toEqual([]);
        await waitFor('the log names the reason', TIMEOUT_MS, () =>
          reason.every((part) => part.test(readLog())) ? true : undefined,
        );
      } finally {
        end(container);
      }

      await api.waitForState('ok');
      expect(await api.waitForShift(late.number)).toMatchObject({ receiptCount: 1 });
      const log = readLog();
      expect(log, 'no sales in the log').not.toMatch(new RegExp(`${secret}|7032[.,]77`));
      expect(log.split('\n').filter((text) => text.length > MAX_LOG_LINE).map((text) => text.slice(0, 200))).toEqual([]);
    });
  }
});
