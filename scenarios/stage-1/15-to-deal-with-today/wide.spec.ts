import { shownFound } from '../../support/count-pages.js';
import { expectInPlace } from '../../support/in-place.js';
import { NOTHING_TO_DEAL_WITH } from '../../support/prepared-morning.js';
import { SEVEN } from '../../support/prepared-shortages.js';
import * as prepared from '../../support/prepared-to-deal-with.js';
import { NO_RISES, NOTHING_TO_DO, TO_DO_FAILS, ToDealWithPages } from '../../support/to-deal-with-pages.js';
import { test } from '../../support/to-deal-with-system.js';

/** Everything as wide as the header, and no text in two lines beside an empty place. */
test.describe.configure({ mode: 'default', timeout: 60_000 });
test.use({ timezoneId: 'Europe/Moscow' });

const WIDTHS = [1024, 1440] as const;
const TO_DEAL_WITH = '/api/to-deal-with';

interface View {
  readonly answers?: Readonly<Record<string, unknown>>;
  readonly show: (pages: ToDealWithPages) => Promise<void>;
}
const morning = (landmark: RegExp) => async (pages: ToDealWithPages) => {
  await pages.openMorning();
  await pages.expectText(landmark);
};
const list = (landmark: RegExp) => async (pages: ToDealWithPages) => {
  await pages.openRises();
  await pages.expectText(landmark);
};
const VIEWS: Readonly<Record<string, View>> = {
  'the morning with all eight and seven shortages': {
    answers: { '/api/shortages': SEVEN },
    async show(pages) {
      await morning(shownFound('6860'))(pages);
      await pages.showMore.click();
      await pages.expectText(/Соус «Цезарь»/);
    },
  },
  'the morning with large numbers': { answers: { [TO_DEAL_WITH]: prepared.LARGE }, show: morning(/99 999 999,99 ₽/) },
  'the morning with nothing to do': { answers: { [TO_DEAL_WITH]: NOTHING_TO_DEAL_WITH }, show: morning(NOTHING_TO_DO) },
  'the morning whose card fails': {
    async show(pages) {
      await pages.page.route(`**${TO_DEAL_WITH}`, (route) => route.fulfill({ status: 503, json: { error: 'database_unavailable' } }));
      await morning(TO_DO_FAILS)(pages);
    },
  },
  'the list with a choice': {
    answers: { [TO_DEAL_WITH]: prepared.FOUR_RISES },
    async show(pages) {
      await list(/Салфетки/)(pages);
      await pages.chooseAll.click();
      await pages.expectChoice(2, '1868.60');
    },
  },
  'the list with large numbers': { answers: { [TO_DEAL_WITH]: prepared.LARGE }, show: list(/9 876 543,21 ₽/) },
  'the list that is empty': { answers: { [TO_DEAL_WITH]: NOTHING_TO_DEAL_WITH }, show: list(NO_RISES) },
  'the journal': { show: (pages) => pages.open('journal').then(() => pages.expectText(shownFound('812.5'))) },
};

for (const width of WIDTHS) {
  test.describe(`a window of ${width} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    for (const [what, { answers, show }] of Object.entries(VIEWS)) {
      test(`everything is in its place: ${what}`, async ({ page, pageLine, stock }) => {
        pageLine.answerWith({ ...prepared.FULL, ...answers });
        const pages = new ToDealWithPages(page, stock.system.webUrl);
        await pages.liveAt();
        await show(pages);
        await expectInPlace(page, `${what}, ${width}`);
      });
    }
  });
}
