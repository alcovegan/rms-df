import { docker } from '../../support/docker.js';
import { RETRY_SECONDS, shareExchange } from '../../support/exchange.js';
import { expect, test } from '../../support/fixtures.js';
import { listenersOf } from '../../support/ports.js';
import type { ExchangeState, ShownShift } from '../../support/shifts-api.js';
import { parseUtcTime } from '../../support/status-api.js';
import { answerInstead, type Errand, type Reply } from '../../support/till-line.js';
import { sha1, type TrainingShift } from '../../support/training-till.js';
import { line, plainAmount, receipt, trainingShift } from '../../support/training-shifts.js';
import { waitFor } from '../../support/waiting.js';

/** Real trouble on the way to the till and in the database. Every scenario repairs what it has broken. */
const MAX_API_ANSWER_MS = 5_000;
const RECOVERY_TIMEOUT_MS = 30_000;
/** RMS gives a silent till at most half a minute, the rest is for a slow machine. */
const SILENT_TILL_TIMEOUT_MS = 45_000;
const PLACE_TIMEOUT_MS = 10_000;
/** Timers and answers are not exact. */
const PAUSE_TOLERANCE_MS = 300;
const DATABASE_DOWN = { status: 503, body: { error: 'database_unavailable' } };

test.describe.configure({ mode: 'default', timeout: 120_000 });

const exchange = shareExchange();
let serverBefore: number[] = [];

test.beforeEach(async () => {
  serverBefore = await listenersOf(exchange().system.ports.server);
});

test.afterEach(async () => {
  const { system } = exchange();
  expect(await listenersOf(system.ports.server), 'the same server process').toEqual(serverBefore);
  expect(system.hasExited, '"pnpm dev" keeps running').toBe(false);
});

interface Loaded {
  readonly shift: TrainingShift;
  readonly shown: ShownShift;
}

/** An open shift that RMS has loaded before the trouble. */
async function loadShift(): Promise<Loaded> {
  const { till, api } = exchange();
  const shift = trainingShift({ closedAt: null });
  await till.putShifts(shift);
  const shown = await api.waitForShift(shift.number);
  await api.waitForState('ok');
  return { shift, shown };
}

/** Closed, with one more receipt: every part of it differs from what RMS has. */
function continued(shift: TrainingShift): TrainingShift {
  const closedAt = `${shift.accountingDay}T22:00:00`;
  return { ...shift, closedAt, receipts: [...shift.receipts, receipt(null, line('Плов', '500'))] };
}

/** The state is told together with the time of the next attempt, and the shift looks as before the trouble. */
async function expectTrouble(
  state: ExchangeState | readonly ExchangeState[],
  { shown }: Loaded,
  timeoutMs?: number,
): Promise<void> {
  const { api } = exchange();
  const report = await api.waitForState(state, timeoutMs);
  expect(report.lastSuccessAt).not.toBeNull();
  expect(parseUtcTime(report.nextAttemptAt)).toBeGreaterThan(parseUtcTime(report.lastSuccessAt));
  expect(await api.shiftsWithNumber(shown.number), 'what was loaded earlier stays as it was').toEqual([shown]);
}

/** After the repair RMS loads what has happened meanwhile, and nobody has to help it. */
async function expectRecovery({ shift, shown }: Loaded): Promise<void> {
  const { api } = exchange();
  await api.waitForState('ok', RECOVERY_TIMEOUT_MS);
  const after = await api.waitForShift(shift.number, 'is complete', ({ receiptCount }) => receiptCount === 3);
  expect(after.id).toBe(shown.id);
  expect(after.closedAt).not.toBeNull();
  expect(plainAmount(after.total)).toBe('2000.5');
}

/**
 * The errand gets this reply from now on. Returns when RMS has got it and has finished the visit, so the state that is
 * read afterwards comes from this reply and not from an earlier trouble.
 */
async function breakOneVisit(errand: Errand, reply: Reply): Promise<void> {
  const { api, line: tillLine } = exchange();
  let plannedBefore: string | null | undefined;
  tillLine.breakWith(async (request) => {
    if (request.errand !== errand) return undefined;
    plannedBefore ??= (await api.read()).exchange.nextAttemptAt;
    return { reply };
  });
  await waitFor(`RMS has got the wrong answer to "${errand}" and plans the next attempt`, RECOVERY_TIMEOUT_MS, async () => {
    const { nextAttemptAt } = (await api.read()).exchange;
    return plannedBefore !== undefined && nextAttemptAt !== null && nextAttemptAt !== plannedBefore ? true : undefined;
  });
}

async function expectPlaceIsFree(): Promise<void> {
  const { till } = exchange();
  const token = await waitFor('RMS holds no place after the trouble', PLACE_TIMEOUT_MS, () => till.tryToTakePlace());
  await till.logOut(token);
}

test.describe('login', () => {
  test('all places are taken: RMS says so, tries again later and recovers when one is free', async () => {
    const { till, api, line: tillLine } = exchange();
    const loaded = await loadShift();
    const token = await waitFor('the scenario takes the only place', PLACE_TIMEOUT_MS, () => till.tryToTakePlace());
    try {
      await till.putShifts(continued(loaded.shift));
      await expectTrouble('no_free_place', loaded);

      // Refused attempts keep the longer pause: RMS must not hammer at a till that has no place.
      tillLine.forgetRecords();
      const attempts = await waitFor('two attempts', RECOVERY_TIMEOUT_MS, () => {
        const refused = tillLine.records.filter(({ status }) => status === 403);
        return refused.length >= 2 ? refused : undefined;
      });
      for (const [index, { startedAt }] of attempts.slice(1).entries()) {
        const pause = startedAt - (attempts[index]?.startedAt ?? 0);
        expect(pause).toBeGreaterThanOrEqual(RETRY_SECONDS * 1_000 - PAUSE_TOLERANCE_MS);
      }
      expect(tillLine.records.filter(({ errand }) => errand === 'shifts' || errand === 'sales')).toEqual([]);
      const { nextAttemptAt } = (await api.read()).exchange;
      expect(parseUtcTime(nextAttemptAt)).toBeLessThan(Date.now() + (RETRY_SECONDS + 5) * 1_000);
    } finally {
      await till.logOut(token);
    }

    await expectRecovery(loaded);
  });

  test('a wrong password is told apart from a till that is down', async () => {
    const { till, line: tillLine } = exchange();
    const loaded = await loadShift();
    await till.putShifts(continued(loaded.shift));
    const newBody = new URLSearchParams({ login: till.access.login, pass: sha1('an old password') }).toString();

    tillLine.breakWith(({ errand }) => (errand === 'log in' ? { newBody } : undefined));
    await expectTrouble('login_refused', loaded);
    tillLine.repair();

    await expectRecovery(loaded);
  });
});

// Only the text about connections means that waiting helps.
test('a refusal with 403 for another reason is a refused login, not a missing place', async () => {
  const { api, line: tillLine } = exchange();
  const loaded = await loadShift();

  for (const text of ['Module 28008806 is blocked within current license', 'Permission denied']) {
    await breakOneVisit('log in', { status: 403, contentType: 'text/plain', text });
    await expectTrouble('login_refused', loaded);
  }

  tillLine.repair();
  await api.waitForState('ok', RECOVERY_TIMEOUT_MS);
});

test.describe('the till is not there', () => {
  test('a till that is switched off: the data stays, RMS recovers by itself', async () => {
    const { till, line: tillLine } = exchange();
    const loaded = await loadShift();
    await till.putShifts(continued(loaded.shift));

    try {
      await tillLine.cut();
      await expectTrouble('till_unavailable', loaded);
    } finally {
      await tillLine.connect();
    }

    await expectRecovery(loaded);
  });

  test('a till that never answers: RMS gives up in time, and the API is as fast as ever', async () => {
    const { till, api, line: tillLine } = exchange();
    const loaded = await loadShift();
    await till.putShifts(continued(loaded.shift));

    tillLine.breakWith(({ errand }) => (errand === 'sales' ? 'hang' : undefined));
    await waitFor('RMS waits for the sales', RECOVERY_TIMEOUT_MS, () =>
      tillLine.underWay('sales').length > 0 ? true : undefined,
    );
    const answer = await api.request();
    expect(answer.status).toBe(200);
    expect(answer.durationMs).toBeLessThan(MAX_API_ANSWER_MS);
    await expectTrouble('till_unavailable', loaded, SILENT_TILL_TIMEOUT_MS);
    await expectPlaceIsFree();
    tillLine.repair();

    await expectRecovery(loaded);
  });
});

test.describe('the till answers nonsense', () => {
  const page: Reply = { status: 200, contentType: 'text/html', text: '<html><body>Сервер запускается</body></html>' };
  const json = (text: string): Reply => ({ status: 200, contentType: 'application/json', text });
  const failure: Reply = { status: 500, contentType: 'text/plain', text: 'java.net.SocketException: Connection reset' };

  interface Nonsense {
    readonly errand: Errand;
    readonly reply: Reply;
    readonly states?: readonly ExchangeState[];
  }
  const nonsense: Record<string, Nonsense> = {
    'a page instead of a token': { errand: 'log in', reply: page },
    'a page instead of the shifts': { errand: 'shifts', reply: page },
    'an object instead of a list of shifts': { errand: 'shifts', reply: json('{"error":"unknown"}') },
    'a half of the report': { errand: 'sales', reply: json('{"data":[{"SessionNum":17,"UniqOrd') },
    // Taken for a report without sales, it would wipe the receipts out.
    'a report without data': { errand: 'sales', reply: json('{}') },
    'an error of the till itself': {
      errand: 'sales',
      reply: failure,
      states: ['till_unavailable', 'till_answer_wrong'],
    },
  };

  const wrongAnswer: readonly ExchangeState[] = ['till_answer_wrong'];
  // One after another for the same shift: a recovery after each of them would only take time.
  test('nothing is saved by halves, the place is free after each of them, RMS recovers', async () => {
    const { till, line: tillLine } = exchange();
    const loaded = await loadShift();
    const { number, accountingDay } = loaded.shift;
    const row = { 'OpenDate.Typed': accountingDay, SessionNum: number, OrderNum: 1, DishCode: '1', DishName: 'Борщ' };
    const withoutSum = [{ ...row, UniqOrderId: 1, DishAmountInt: 1, DishDiscountSumInt: null }];
    const all: Record<string, Nonsense> = {
      ...nonsense,
      // It must not be taken for zero.
      'sales without a sum': { errand: 'sales', reply: json(JSON.stringify({ data: withoutSum, summary: [] })) },
    };

    // Whatever RMS would take from now on differs from what it has.
    tillLine.breakWith(answerInstead('log in', page));
    await till.putShifts(continued(loaded.shift));
    for (const [what, { errand, reply, states = wrongAnswer }] of Object.entries(all)) {
      await test.step(what, async () => {
        await breakOneVisit(errand, reply);
        await expectTrouble(states, loaded);
        await expectPlaceIsFree();
      });
    }

    tillLine.repair();
    await expectRecovery(loaded);
  });
});

test.describe('the database goes down during a poll', () => {
  const outages = {
    stopped: { begin: 'stop', end: 'start' },
    'hanging and silent': { begin: 'pause', end: 'unpause' },
  } as const;

  for (const [how, { begin, end }] of Object.entries(outages)) {
    test(`${how}: the API says so in time, the server lives and loads the shift afterwards`, async () => {
      const { system, till, api, line: tillLine } = exchange();
      const loaded = await loadShift();
      await till.configure({ responseDelayMs: 1_000 });
      await till.putShifts(continued(loaded.shift));
      await waitFor('RMS waits for the till', RECOVERY_TIMEOUT_MS, () =>
        tillLine.underWay('shifts', 'sales').length > 0 ? true : undefined,
      );

      try {
        docker(begin, system.databaseContainer);
        const answer = await api.request();
        expect(answer).toMatchObject(DATABASE_DOWN);
        expect(answer.durationMs).toBeLessThan(MAX_API_ANSWER_MS);
        // The poll ends without a database, and it still has to give its place back.
        await till.configure({ responseDelayMs: 0 });
        await expectPlaceIsFree();
      } finally {
        docker(end, system.databaseContainer);
      }

      await waitFor('the API works again', RECOVERY_TIMEOUT_MS, async () =>
        (await api.request()).status === 200 ? true : undefined,
      );
      await expectRecovery(loaded);
    });
  }
});
