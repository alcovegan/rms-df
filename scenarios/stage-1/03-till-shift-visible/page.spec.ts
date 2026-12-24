import type { Page, Route } from '@playwright/test';

import { shareExchange } from '../../support/exchange.js';
import { expect, test } from '../../support/fixtures.js';
import { expectNotReloaded, markAsLoadedOnce, SHIFTS_REQUEST } from '../../support/open-page.js';
import { findSmallButtons, measureTextContrast, measureWidth, MIN_CONTRAST, PHONE_WIDTH } from '../../support/readability.js';
import type { ExchangeState, ShiftsReport, ShownShift } from '../../support/shifts-api.js';
import { DATABASE_DOWN, SERVER_SILENT, ShiftsPage, shownDay, wholeNumber } from '../../support/shifts-page.js';
import { ADVICE, PAGE_UPDATE_TIMEOUT_MS, StatusPage } from '../../support/status-page.js';
import { line, receipt, tillDay, trainingShift } from '../../support/training-shifts.js';
import { waitFor } from '../../support/waiting.js';

/**
 * The page «Смены». The first scenarios go all the way from the till to the screen. The rest put an answer of the
 * server together, because the page has to look right in every state, also in those that are hard to cause.
 */
const EMPTY = /появ[ия]тся/i;
/** Words of another state must not be on the page. */
const NO_TROUBLE = /не отвечает|недоступн|нет свободн|не пустила|ошибк/i;
/** The page asks every few seconds and RMS asks the till every second. */
const TILL_TO_PAGE_TIMEOUT_MS = PAGE_UPDATE_TIMEOUT_MS + 5_000;
const MINUTE_MS = 60_000;
const COLOR_SCHEMES = ['light', 'dark'] as const;

test.describe.configure({ mode: 'default', timeout: 60_000 });

const exchange = shareExchange();

const CLOSED: ShownShift = {
  id: '01990000-0000-7000-8000-000000000001',
  number: 583,
  accountingDay: '2026-12-22',
  openedAt: '2026-12-22T07:00:00.000Z',
  closedAt: '2026-12-22T20:15:00.000Z',
  receiptCount: 112,
  total: '84500.00',
};
const OPEN: ShownShift = {
  ...CLOSED,
  id: '01990000-0000-7000-8000-000000000002',
  number: 584,
  accountingDay: '2026-12-23',
  openedAt: '2026-12-23T07:00:00.000Z',
  closedAt: null,
  receiptCount: 47,
  total: '31234.5',
};
const CLOSED_BLOCK = [wholeNumber(583), shownDay('2026-12-22'), wholeNumber(112), /(?<!\d)84 500 ₽/, /закрыта/i];
const OPEN_BLOCK = [wholeNumber(584), shownDay('2026-12-23'), wholeNumber(47), /(?<!\d)31 234,50 ₽/, /открыта/i];

function reportOf(state: ExchangeState, shifts: readonly ShownShift[]): ShiftsReport {
  const now = Date.now();
  const hasTried = state !== 'waiting';
  return {
    exchange: {
      state,
      lastSuccessAt: hasTried && shifts.length > 0 ? new Date(now - 7 * MINUTE_MS).toISOString() : null,
      nextAttemptAt: hasTried ? new Date(now + 3 * MINUTE_MS).toISOString() : null,
    },
    shifts,
  };
}

async function answerWith(page: Page, report: ShiftsReport): Promise<void> {
  await page.route(SHIFTS_REQUEST, (route) => route.fulfill({ json: report }));
}

async function openShifts(page: Page): Promise<ShiftsPage> {
  const shiftsPage = new ShiftsPage(page);
  await shiftsPage.open(exchange().system.webUrl);
  return shiftsPage;
}

/** Keeps the page waiting for its first answer. */
async function holdShiftsRequests(page: Page): Promise<{ firstRequest: Promise<void>; release: () => void }> {
  const { promise: released, resolve: release } = Promise.withResolvers<void>();
  const { promise: firstRequest, resolve: reportRequest } = Promise.withResolvers<void>();
  await page.route(SHIFTS_REQUEST, async (route) => {
    reportRequest();
    await released;
    await route.fulfill({ json: reportOf('ok', [CLOSED]) });
  });
  return { firstRequest, release };
}

test.describe('from the till to the screen', () => {
  test('a shift of the till appears on the open page and closes there, without a reload', async ({ page }) => {
    const { till } = exchange();
    const shift = trainingShift({
      closedAt: null,
      receipts: [receipt(1, line('Банкет', '84000')), receipt(null, line('Кофе', '250')), receipt(null, line('Кофе', '250'))],
    });
    const shiftsPage = await openShifts(page);
    await markAsLoadedOnce(page);

    await till.putShifts(shift);
    const facts = [wholeNumber(shift.number), shownDay(tillDay(-1)), wholeNumber(3), /(?<!\d)84 500 ₽/];
    await shiftsPage.waitForBlock([...facts, /открыта/i], TILL_TO_PAGE_TIMEOUT_MS);
    await test.info().attach('open shift', { body: await page.screenshot(), contentType: 'image/png' });

    await till.putShifts({ ...shift, closedAt: `${shift.accountingDay}T23:00:00` });
    await shiftsPage.waitForBlock([...facts, /закрыта/i], TILL_TO_PAGE_TIMEOUT_MS);
    await expectNotReloaded(page);
  });

  test('without a free place the page says so above the shifts and calms down afterwards', async ({ page }) => {
    const { till, api } = exchange();
    const shift = trainingShift();
    await till.putShifts(shift);
    await api.waitForShift(shift.number);
    const shiftsPage = await openShifts(page);
    await shiftsPage.waitForBlock([wholeNumber(shift.number)]);
    const calm = await shiftsPage.text();
    expect(calm).not.toMatch(/лицензи|мест/i);

    const token = await waitFor('the scenario takes the only place', PAGE_UPDATE_TIMEOUT_MS, () => till.tryToTakePlace());
    try {
      await shiftsPage.expectText(/лицензи|мест/i, TILL_TO_PAGE_TIMEOUT_MS);
      await shiftsPage.waitForBlock([wholeNumber(shift.number), /1 500,50 ₽/]);
      await test.info().attach('no free place', { body: await page.screenshot(), contentType: 'image/png' });
    } finally {
      await till.logOut(token);
    }

    await expect.poll(() => shiftsPage.text(), { timeout: TILL_TO_PAGE_TIMEOUT_MS }).not.toMatch(/лицензи|мест/i);
  });
});

test.describe('addresses', () => {
  test('the navigation joins «Смены» and «Состояние системы», the start page still leads to the second', async ({ page }) => {
    const { system } = exchange();
    const statusPage = new StatusPage(page);
    const shiftsPage = new ShiftsPage(page);
    await statusPage.open(system.webUrl);
    await expect(page).toHaveURL(system.statusPageUrl);
    await statusPage.expectState('working');

    await page.getByRole('link', { name: 'Смены' }).click();
    await expect(shiftsPage.heading).toBeVisible();
    await expect(page).toHaveURL(`${system.webUrl}shifts`);

    await page.getByRole('link', { name: 'Состояние системы' }).click();
    await statusPage.expectState('working');
    await expect(page).toHaveURL(system.statusPageUrl);
    await expect(shiftsPage.heading).toHaveCount(0);
  });
});

test.describe('the list', () => {
  test('number, day, receipts and sum of every shift stand together, the newest above', async ({ page }) => {
    await answerWith(page, reportOf('ok', [OPEN, CLOSED]));
    const shiftsPage = await openShifts(page);

    const open = await shiftsPage.waitForBlock(OPEN_BLOCK);
    const closed = await shiftsPage.waitForBlock(CLOSED_BLOCK);

    expect(open.text, 'only this shift').not.toMatch(wholeNumber(583));
    expect(closed.text, 'only this shift').not.toMatch(wholeNumber(584));
    expect(open.bottom).toBeLessThanOrEqual(closed.top + 1);
    // Kopecks only if there are any, and nobody needs to know that the sum came as 84500.00.
    await shiftsPage.expectNoText(/84 500,00|84500/);
    await shiftsPage.expectNoText(NO_TROUBLE);
    await shiftsPage.expectNoText(EMPTY);
  });

  test.describe('on the other side of the world', () => {
    test.use({ timezoneId: 'America/Los_Angeles' });

    test('the day of a shift is the one of the till, whatever the clock of the reader says', async ({ page }) => {
      await answerWith(page, reportOf('ok', [OPEN, CLOSED]));
      const shiftsPage = await openShifts(page);

      await shiftsPage.waitForBlock(CLOSED_BLOCK);
      await shiftsPage.waitForBlock(OPEN_BLOCK);
    });
  });

  test('one kopeck and an empty shift are shown as they are', async ({ page }) => {
    const kopeck = { ...CLOSED, receiptCount: 1, total: '10000.01' };
    const empty = { ...OPEN, receiptCount: 0, total: '0' };
    await answerWith(page, reportOf('ok', [empty, kopeck]));
    const shiftsPage = await openShifts(page);

    await shiftsPage.waitForBlock([wholeNumber(583), /(?<!\d)10 000,01 ₽/]);
    await shiftsPage.waitForBlock([wholeNumber(584), /(?<![\d.,])0 ₽/]);
  });
});

test.describe('states of the page', () => {
  test('while the first answer is on its way the page says that it is loading', async ({ page }) => {
    const held = await holdShiftsRequests(page);
    const shiftsPage = await openShifts(page);
    await held.firstRequest;
    const loading = await shiftsPage.text();

    held.release();
    await shiftsPage.waitForBlock(CLOSED_BLOCK);
    const loaded = await shiftsPage.text();

    expect(loading).toMatch(/загруж|получа|ждём|провер/i);
    expect(loaded).not.toMatch(/загружа/i);
    expect(loading, 'nobody knows yet that there are no shifts').not.toMatch(EMPTY);
    expect(loading).not.toMatch(NO_TROUBLE);
  });

  for (const state of ['waiting', 'ok'] as const) {
    test(`without shifts the page says when they will appear: ${state}`, async ({ page }) => {
      await answerWith(page, reportOf(state, []));
      const shiftsPage = await openShifts(page);

      await shiftsPage.expectText(EMPTY);
      await shiftsPage.expectNoText(NO_TROUBLE);
      await shiftsPage.expectNoText(/₽/);
    });
  }

  const outages: Record<string, { text: RegExp; answer: (route: Route) => Promise<void> }> = {
    'the server is silent': { text: SERVER_SILENT, answer: (route) => route.abort('connectionrefused') },
    // This is how the development server of Vite answers when the API server behind it is dead.
    'a proxy answers for the server': {
      text: SERVER_SILENT,
      answer: (route) => route.fulfill({ status: 502, contentType: 'text/plain', body: '' }),
    },
    'the database is down': {
      text: DATABASE_DOWN,
      answer: (route) => route.fulfill({ status: 503, json: { error: 'database_unavailable' } }),
    },
  };
  for (const [what, { text, answer }] of Object.entries(outages)) {
    test(`${what}: the page says so, gives advice and recovers without a reload`, async ({ page }) => {
      await page.route(SHIFTS_REQUEST, answer);
      const shiftsPage = await openShifts(page);
      await shiftsPage.expectText(text);
      expect(await shiftsPage.text()).toMatch(ADVICE);
      await shiftsPage.expectNoText(EMPTY);
      await markAsLoadedOnce(page);

      await page.unroute(SHIFTS_REQUEST);
      await answerWith(page, reportOf('ok', [CLOSED]));

      await shiftsPage.waitForBlock(CLOSED_BLOCK, PAGE_UPDATE_TIMEOUT_MS);
      await shiftsPage.expectNoText(text);
      await expectNotReloaded(page);
    });
  }
});

test.describe('trouble with the till', () => {
  /** What the message is about: the till, or the shifts that RMS could not keep. */
  const troubles = {
    no_free_place: /касс/i,
    login_refused: /касс/i,
    till_unavailable: /касс/i,
    till_answer_wrong: /касс/i,
    not_saved: /сохран|запис/i,
  } as const;
  type Trouble = keyof typeof troubles;
  const states = Object.keys(troubles) as Trouble[];

  for (const state of states) {
    test(`${state}: a message above the list, and the list stays`, async ({ page }) => {
      const report = reportOf(state, [CLOSED]);
      await answerWith(page, report);
      const shiftsPage = await openShifts(page);

      const shift = await shiftsPage.waitForBlock(CLOSED_BLOCK);
      const message = await shiftsPage.waitForBlock([troubles[state], ADVICE]);
      expect(message.text, 'a person cannot read codes').not.toMatch(/[a-z]+_[a-z]+/);
      expect(message.top, 'the message is above the shift').toBeLessThan(shift.top);
      // When RMS tries again, as a time of the clock or as the time left.
      const clock = await page.evaluate(
        (iso) => new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }),
        report.exchange.nextAttemptAt ?? '',
      );
      await shiftsPage.expectText(new RegExp(`(?<!\\d)${clock}(?!\\d)|через[^.]{0,30}(минут|секунд|мин|сек)`, 'i'));
    });
  }

  test('every trouble has words of its own, and they go away together with it', async ({ page }) => {
    const messages: string[] = [];
    for (const state of states) {
      const report = reportOf(state, [CLOSED]);
      // The same time everywhere, otherwise it alone would make the texts different.
      const exchangeReport = { ...report.exchange, nextAttemptAt: '2026-12-24T09:00:00.000Z', lastSuccessAt: null };
      await page.unroute(SHIFTS_REQUEST);
      await answerWith(page, { ...report, exchange: exchangeReport });
      const shiftsPage = await openShifts(page);
      messages.push((await shiftsPage.waitForBlock([troubles[state], ADVICE])).text);
    }
    expect(new Set(messages).size).toBe(states.length);

    // The page that is open already calms down by itself.
    const lastMessage = messages.at(-1) ?? '';
    await markAsLoadedOnce(page);
    await page.unroute(SHIFTS_REQUEST);
    await answerWith(page, reportOf('ok', [CLOSED]));
    const shiftsPage = new ShiftsPage(page);
    await expect.poll(() => shiftsPage.text(), { timeout: PAGE_UPDATE_TIMEOUT_MS }).not.toContain(lastMessage);
    await shiftsPage.waitForBlock(CLOSED_BLOCK);
    await expectNotReloaded(page);
  });

  test('trouble before the first shift is told as well', async ({ page }) => {
    await answerWith(page, reportOf('till_unavailable', []));
    const shiftsPage = await openShifts(page);

    await shiftsPage.waitForBlock([/касс/i, ADVICE]);
  });
});

test.describe('S51: phone, contrast and themes', () => {
  test.use({
    viewport: { width: PHONE_WIDTH, height: 740 },
    isMobile: true,
    hasTouch: true,
    contextOptions: { reducedMotion: 'reduce' },
  });

  const large = { ...CLOSED, number: 1_234_567, receiptCount: 12_345, total: '123456789.05' };
  const views: Record<string, (page: Page) => Promise<unknown>> = {
    'the list': (page) => answerWith(page, reportOf('ok', [OPEN, large])),
    'no shifts': (page) => answerWith(page, reportOf('ok', [])),
    'no free place': (page) => answerWith(page, reportOf('no_free_place', [OPEN, large])),
    'wrong answers of the till': (page) => answerWith(page, reportOf('till_answer_wrong', [OPEN, large])),
    'shifts that are not saved': (page) => answerWith(page, reportOf('not_saved', [OPEN, large])),
    'a silent server': (page) => page.route(SHIFTS_REQUEST, (route) => route.abort('connectionrefused')),
    'no database': (page) =>
      page.route(SHIFTS_REQUEST, (route) => route.fulfill({ status: 503, json: { error: 'database_unavailable' } })),
    loading: holdShiftsRequests,
  };
  const landmarks: Record<string, RegExp> = {
    'the list': /31 234,50 ₽/,
    'no shifts': EMPTY,
    'no free place': /31 234,50 ₽/,
    'wrong answers of the till': /31 234,50 ₽/,
    'shifts that are not saved': /31 234,50 ₽/,
    'a silent server': SERVER_SILENT,
    'no database': DATABASE_DOWN,
    loading: /загруж|получа|ждём|провер/i,
  };

  for (const colorScheme of COLOR_SCHEMES) {
    test.describe(`${colorScheme} theme`, () => {
      test.use({ colorScheme });

      for (const [view, prepare] of Object.entries(views)) {
        test(`the page is readable at ${PHONE_WIDTH} px: ${view}`, async ({ page }) => {
          await prepare(page);
          const shiftsPage = await openShifts(page);
          await shiftsPage.expectText(landmarks[view] ?? /₽/);

          const width = await measureWidth(page);
          expect.soft(width.viewportWidth, 'the page must use the width of the phone').toBe(PHONE_WIDTH);
          expect.soft(width.contentWidth, 'no horizontal scroll').toBeLessThanOrEqual(PHONE_WIDTH);
          expect.soft(width.cutTexts, 'no text outside of the screen').toEqual([]);
          expect.soft(await findSmallButtons(page), 'buttons smaller than 44x44').toEqual([]);
          const contrasts = await measureTextContrast(page);
          expect.soft(contrasts.length, 'the page has text to measure').toBeGreaterThan(0);
          expect.soft(contrasts.filter(({ ratio }) => ratio < MIN_CONTRAST), 'text with low contrast').toEqual([]);
          await test.info().attach(`${view}, ${colorScheme}`, {
            body: await page.screenshot({ fullPage: true }),
            contentType: 'image/png',
          });
        });
      }
    });
  }
});
