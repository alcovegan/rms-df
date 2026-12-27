import { LOADING, SERVER_SILENT } from '../../support/app-page.js';
import { shownFound } from '../../support/count-pages.js';
import { expectInPlace } from '../../support/in-place.js';
import { morningOfOne, S5, SAVING } from '../../support/prepared-morning.js';
import * as prepared from '../../support/prepared-shortages.js';
import { CARD_FAILS, NEVER_COUNTED, NO_SHORTAGES, NOTHING_LEFT, NOTHING_TOGETHER, ShortagesPages, shownAddedUp, shownChosen } from '../../support/shortages-pages.js';
import { test } from '../../support/shortages-system.js';
import { PAGE_UPDATE_TIMEOUT_MS } from '../../support/status-page.js';

/** Everything as wide as the header, and no text in two lines beside an empty place. */
test.describe.configure({ mode: 'default', timeout: 60_000 });
test.use({ timezoneId: 'Europe/Moscow' });

const WIDTHS = [768, 1024, 1440] as const;
const SHORTAGES = '/api/shortages';

interface View {
  readonly answers?: Readonly<Record<string, unknown>>;
  readonly show: (pages: ShortagesPages) => Promise<void>;
}
const morning = (landmark: RegExp) => async (pages: ShortagesPages) => {
  await pages.openMorning();
  await pages.expectText(landmark);
};
const list = (landmark: RegExp) => async (pages: ShortagesPages) => {
  await pages.openShortages();
  await pages.expectText(landmark);
};
const VIEWS: Readonly<Record<string, View>> = {
  'the morning with seven shortages': { show: morning(shownFound('2845.79')) },
  'the morning with one': { answers: { '/api/morning': morningOfOne(S5), [SHORTAGES]: prepared.OF_S59 }, show: morning(shownFound('282.48')) },
  'the morning with large sums': { answers: { [SHORTAGES]: prepared.LARGE }, show: morning(/99 999 999,99 ₽/) },
  'the morning without a shortage': { answers: { '/api/morning': morningOfOne(SAVING), [SHORTAGES]: prepared.NOTHING_OPEN }, show: morning(NO_SHORTAGES) },
  'the morning without a count': { answers: { [SHORTAGES]: prepared.NEVER_COUNTED }, show: morning(NEVER_COUNTED) },
  'the morning whose card fails': {
    async show(pages) {
      await pages.page.route(`**${SHORTAGES}`, (route) => route.fulfill({ status: 503, json: { error: 'database_unavailable' } }));
      await morning(CARD_FAILS)(pages);
    },
  },
  'the list': { show: list(/Салфетки/) },
  'the list with a choice': {
    async show(pages) {
      await list(/Салфетки/)(pages);
      await pages.chooseAll.click();
      await pages.expectText(shownChosen(4, '2003.28'));
    },
  },
  'the morning with hints': { answers: { [SHORTAGES]: prepared.only(prepared.FLOUR, prepared.FOUND_LATER, prepared.ON_BOTH_SIDES) }, show: morning(NOTHING_TOGETHER) },
  'the list with every hint': { answers: { [SHORTAGES]: prepared.HINTS }, show: list(shownAddedUp(5, 'подсч[её]тов')) },
  'the list with large numbers': { answers: { [SHORTAGES]: prepared.LARGE }, show: list(/123 456,789 л/) },
  'the list that is empty': { answers: { [SHORTAGES]: prepared.NOTHING_OPEN }, show: list(NOTHING_LEFT) },
  'the list that nobody has begun': { answers: { [SHORTAGES]: prepared.NEVER_COUNTED }, show: list(NEVER_COUNTED) },
  'the journal': { show: (pages) => pages.open('journal').then(() => pages.expectText(/разобрали недостач/i)) },
};

for (const width of WIDTHS) {
  test.describe(`a window of ${width} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    for (const [what, { answers, show }] of Object.entries(VIEWS)) {
      test(`everything is in its place: ${what}`, async ({ page, pageLine, stock }) => {
        pageLine.answerWith({ ...prepared.FULL, ...answers });
        const pages = new ShortagesPages(page, stock.system.webUrl);
        await pages.liveAt();
        await show(pages);
        await expectInPlace(page, `${what}, ${width}`);
      });
    }

    test('everything is in its place: while the list loads and without a server', async ({ page, pageLine, stock }) => {
      pageLine.answerWith(prepared.FULL);
      const pages = new ShortagesPages(page, stock.system.webUrl);
      await pages.liveAt();
      const release = pageLine.hold();
      await list(LOADING)(pages);
      await expectInPlace(page, `the list on its way, ${width}`);
      release();
      pageLine.breakFor('questions', 'server silent');
      await pages.openShortages();
      await pages.expectText(SERVER_SILENT, PAGE_UPDATE_TIMEOUT_MS);
      await expectInPlace(page, `the list without a server, ${width}`);
    });
  });
}
