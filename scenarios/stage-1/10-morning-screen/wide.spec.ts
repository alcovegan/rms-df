import type { Page } from '@playwright/test';

import { LOADING, SERVER_SILENT } from '../../support/app-page.js';
import { MorningPages, NO_SHIFTS, OVERSPENT, SET_TARGET, shownKopecks } from '../../support/morning-pages.js';
import { CALCULATING_VENUE_DAY, DAY, DEAR_ID, EMPTY_VENUE_DAY, FULL, INCOMPLETE, INCOMPLETE_VENUE_DAY, LARGE_VENUE_DAY, MISSING, morningOf, morningOfOne, NO_RECIPE, NO_SHIFT, NO_TARGET, S5 } from '../../support/prepared-morning.js';
import { findNeedlessWraps, measureCardRows, measureEdges, measureWidth, PHONE_WIDTH } from '../../support/readability.js';
import { CALCULATING, PARTIAL, shownSum } from '../../support/sales-pages.js';
import { expect, test } from '../../support/sales-system.js';
import { PAGE_UPDATE_TIMEOUT_MS } from '../../support/status-page.js';

/** The arrangement of the approved prototype in our frame: everything as wide as the header, and no text in two lines beside an empty place. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const WIDTHS = [768, 1024, 1440] as const;
/** From here on two cards stand side by side. */
const COLUMNS_FROM = 1024;
/** Boxes may end on a part of a point. */
const TOLERANCE = 1.5;
const DAY_ADDRESS = `/api/venues/${DEAR_ID}/days/${DAY}`;

async function expectInPlace(page: Page, what: string): Promise<void> {
  const { header, content } = await measureEdges(page);
  expect.soft(Math.abs(content.left - header.left), `${what}: left edges, ${content.left} and ${header.left}`).toBeLessThanOrEqual(TOLERANCE);
  expect.soft(Math.abs(content.right - header.right), `${what}: right edges, ${content.right} and ${header.right}`).toBeLessThanOrEqual(TOLERANCE);
  const rows = await measureCardRows(page);
  expect.soft(rows.length, `${what}: there are cards`).toBeGreaterThan(0);
  const narrow = rows.filter(({ left, right }) => Math.abs(left - header.left) > TOLERANCE || Math.abs(right - header.right) > TOLERANCE);
  expect.soft(narrow, `${what}: every card or row of cards is as wide as the header, ${header.left} to ${header.right}`).toEqual([]);
  const { viewportWidth, contentWidth, cutTexts } = await measureWidth(page);
  expect.soft(contentWidth, `${what}: no horizontal scroll`).toBeLessThanOrEqual(viewportWidth);
  expect.soft(cutTexts, `${what}: no text outside of the window`).toEqual([]);
  expect.soft(await findNeedlessWraps(page), `${what}: no text wraps beside an empty place`).toEqual([]);
  await test.info().attach(what, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
}

interface View {
  readonly answers?: Readonly<Record<string, unknown>>;
  readonly show: (pages: MorningPages) => Promise<void>;
}
const morning = (landmark: RegExp) => async (pages: MorningPages) => {
  await pages.openMorning();
  await pages.expectText(landmark);
};
const day = (landmark: RegExp) => async (pages: MorningPages) => {
  await pages.openVenueDay(DEAR_ID, DAY);
  await pages.expectText(landmark);
};
const VIEWS: Readonly<Record<string, View>> = {
  'the morning of three venues': { show: morning(OVERSPENT) },
  'a morning where everything is missing': { answers: { '/api/morning': MISSING }, show: morning(CALCULATING) },
  'an incomplete morning': { answers: { '/api/morning': morningOfOne(INCOMPLETE, { unknownCosts: [NO_RECIPE] }) }, show: morning(PARTIAL) },
  'a morning without a target': { answers: { '/api/morning': morningOfOne(NO_TARGET, { target: null }) }, show: morning(SET_TARGET) },
  'a morning without a shift': { answers: { '/api/morning': morningOfOne(NO_SHIFT) }, show: morning(NO_SHIFTS) },
  'an empty system': { answers: { '/api/morning': morningOf([], { ...NO_SHIFT, target: null }) }, show: morning(/group:create/) },
  'the day of a venue': {
    async show(pages) {
      await day(/Салат «Цезарь»/)(pages);
      await pages.reveal(/9,5 кг/);
    },
  },
  'the day of a venue with a dish without a cost': { answers: { [DAY_ADDRESS]: INCOMPLETE_VENUE_DAY }, show: day(PARTIAL) },
  'the day of a venue with large sums': { answers: { [DAY_ADDRESS]: LARGE_VENUE_DAY }, show: day(/99 999 999,99 ₽/) },
  'the day of a venue without a shift': { answers: { [DAY_ADDRESS]: EMPTY_VENUE_DAY }, show: day(/не было|нет смен|не работал/i) },
  'the day of a venue that is being calculated': { answers: { [DAY_ADDRESS]: CALCULATING_VENUE_DAY }, show: day(CALCULATING) },
  'the plan': { show: (pages) => pages.openPlan(DEAR_ID).then(() => expect(pages.target).toBeVisible()) },
  'the journal': { show: (pages) => pages.open('journal').then(() => pages.expectText(/план фудкоста/i)) },
};

for (const width of WIDTHS) {
  test.describe(`a window of ${width} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    for (const [what, { answers, show }] of Object.entries(VIEWS)) {
      test(`everything is in its place: ${what}`, async ({ page, pageLine, stock }) => {
        pageLine.answerWith({ ...FULL, ...answers });
        await show(new MorningPages(page, stock.system.webUrl));
        await expectInPlace(page, `${what}, ${width}`);
      });
    }

    test('everything is in its place: while it loads and without a server', async ({ page, pageLine, stock }) => {
      const pages = new MorningPages(page, stock.system.webUrl);
      pageLine.answerWith(FULL);
      const release = pageLine.hold();
      await pages.openMorning();
      await pages.expectText(LOADING);
      await expectInPlace(page, 'the morning on its way');
      release();
      pageLine.breakFor('questions', 'server silent');
      for (const open of [() => pages.openMorning(), () => pages.openVenueDay(DEAR_ID, DAY), () => pages.openPlan(DEAR_ID)]) {
        await open();
        await pages.expectText(SERVER_SILENT, PAGE_UPDATE_TIMEOUT_MS);
        await expectInPlace(page, 'without a server');
      }
    });
  });
}

/** Where the four parts of the morning stand: the bright card by its text, the others by their headings. */
async function placesOf(pages: MorningPages): Promise<Readonly<Record<'bright' | 'foodCost' | 'revenue' | 'venues', { readonly x: number; readonly y: number }>>> {
  const boxOf = async (what: string, pattern: RegExp) => {
    const place = what === 'bright' ? pages.main.getByText(pattern).first() : pages.part(pattern);
    await expect(place, what).toBeVisible();
    const box = await place.boundingBox();
    if (!box) throw new Error(`${what} is on the page`);
    return { x: box.x, y: box.y };
  };
  return { bright: await boxOf('bright', OVERSPENT), foodCost: await boxOf('food cost', /фудкост/i), revenue: await boxOf('revenue', /выручка/i), venues: await boxOf('venues', /заведения/i) };
}

for (const width of [COLUMNS_FROM, 1440]) {
  test.describe(`the arrangement at ${width} px`, () => {
    test.use({ viewport: { width, height: 900 } });
    test('the bright card above, food cost and revenue side by side, the venues below', async ({ page, pageLine, stock }) => {
      pageLine.answerWith({ ...FULL, '/api/morning': morningOfOne(S5) });
      const pages = new MorningPages(page, stock.system.webUrl);
      await pages.openMorning();
      await pages.expectText(shownSum('4500'));
      const { bright, foodCost, revenue, venues } = await placesOf(pages);
      expect(foodCost.y, 'below the bright card').toBeGreaterThan(bright.y + 100);
      expect(Math.abs(foodCost.y - revenue.y), 'side by side').toBeLessThan(8);
      expect(revenue.x).toBeGreaterThan(foodCost.x + 300);
      expect(venues.y, 'the venues below both').toBeGreaterThan(revenue.y + 100);
    });
  });
}

test.describe('the arrangement on a phone', () => {
  test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true });
  test('one card below the other, and the sum of yesterday can be seen without scrolling', async ({ page, pageLine, stock }) => {
    pageLine.answerWith(FULL);
    const pages = new MorningPages(page, stock.system.webUrl);
    await pages.openMorning();
    await pages.expectText(OVERSPENT);
    const { bright, foodCost, revenue, venues } = await placesOf(pages);
    expect([bright.y, foodCost.y, revenue.y, venues.y]).toEqual([bright.y, foodCost.y, revenue.y, venues.y].toSorted((one, other) => one - other));
    expect(revenue.y).toBeGreaterThan(foodCost.y + 100);
    expect((await pages.waitForBlock([shownKopecks('1175.3')])).bottom, 'the first thing in the morning').toBeLessThanOrEqual(740);
  });
});
