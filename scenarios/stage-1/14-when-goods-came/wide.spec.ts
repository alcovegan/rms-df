import type { Page } from '@playwright/test';

import { ArrivalPages, BEFORE_COUNT, CHOOSE_EARLIER, IN_OPENING_BALANCE, MOSCOW, NOT_MORE, OPENED_LATELY } from '../../support/arrival-pages.js';
import { giveOwnClock } from '../../support/phone-clock.js';
import { answersWith, CHICKEN, countedItem, EGG, LONG, NOW, recordedWith, SALT, USER, WAREHOUSE_NAME } from '../../support/prepared-arrivals.js';
import { findNeedlessWraps, measureCardRows, measureEdges, measureWidth } from '../../support/readability.js';
import { expect, test } from '../../support/shortages-system.js';

/** On a tablet and a computer: everything exactly below the header, and no text in two lines beside an empty place. */
test.describe.configure({ mode: 'default', timeout: 60_000 });
test.use({ timezoneId: MOSCOW });

const WIDTHS = [1024, 1440] as const;
/** Boxes may end on a part of a point. */
const TOLERANCE = 1.5;
/** A field is not stretched over the window: at most this part of the content. */
const WIDEST_FIELD = 2 / 3;

async function expectInPlace(page: Page, what: string): Promise<void> {
  const { header, content } = await measureEdges(page);
  expect.soft(Math.abs(content.left - header.left), `${what}: left edges, ${content.left} and ${header.left}`).toBeLessThanOrEqual(TOLERANCE);
  expect.soft(Math.abs(content.right - header.right), `${what}: right edges, ${content.right} and ${header.right}`).toBeLessThanOrEqual(TOLERANCE);
  const rows = await measureCardRows(page);
  const narrow = rows.filter(({ left, right }) => Math.abs(left - header.left) > TOLERANCE || Math.abs(right - header.right) > TOLERANCE);
  expect.soft(rows.length, `${what}: there are cards`).toBeGreaterThan(0);
  expect.soft(narrow, `${what}: every card or row of cards is as wide as the header, ${header.left} to ${header.right}`).toEqual([]);
  const { viewportWidth, contentWidth, cutTexts } = await measureWidth(page);
  expect.soft(contentWidth, `${what}: no horizontal scroll`).toBeLessThanOrEqual(viewportWidth);
  expect.soft(cutTexts, `${what}: no text outside of the window`).toEqual([]);
  expect.soft(await findNeedlessWraps(page), `${what}: no text wraps beside an empty place`).toEqual([]);
  await test.info().attach(what, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
}

const ITEMS = [LONG, EGG, CHICKEN, SALT];
const COUNTED = ITEMS.map((item) =>
  countedItem(item, item === CHICKEN || item === SALT ? { openedAt: '2026-12-27T09:00:00.000Z' } : { openedAt: '2026-12-24T07:00:00.000Z', lastCountedAt: '2026-12-27T11:00:00.000Z' }),
);
const VIEWS: Readonly<Record<string, { readonly landmark: RegExp; readonly act?: (pages: ArrivalPages) => Promise<void> }>> = {
  'counted already or opened lately': { landmark: CHOOSE_EARLIER, act: (pages) => pages.expectText(OPENED_LATELY) },
  // After the opening balances of today.
  'a moment before the count': { landmark: BEFORE_COUNT, act: (pages) => pages.cameAt('2026-12-27T13:00') },
  'there before RMS': {
    landmark: IN_OPENING_BALANCE,
    async act(pages) {
      await pages.cameAt('2026-12-24T09:30');
      const { content } = await measureEdges(pages.page);
      for (const field of await pages.momentFields.all()) {
        const { width = Infinity } = (await field.boundingBox()) ?? {};
        expect.soft(width / (content.right - content.left), 'a part of the content').toBeLessThanOrEqual(WIDEST_FIELD);
      }
    },
  },
  'recorded and counted since': {
    landmark: NOT_MORE,
    async act(pages) {
      // After the opening balances of today.
      await pages.cameAt('2026-12-27T13:00');
      await pages.mainButton.click();
    },
  },
};

for (const width of WIDTHS) {
  test.describe(`a window of ${width} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    for (const [name, { landmark, act }] of Object.entries(VIEWS)) {
      test(`everything is in its place: ${name}`, async ({ page, pageLine, stock }) => {
        const answer = recordedWith(...ITEMS.map((item) => ({ item, quantity: '13.5', countedAfter: '2026-12-27T11:00:00.000Z' })));
        pageLine.answerWith({ ...answersWith(...COUNTED), 'POST /api/goods-receipts': answer });
        await giveOwnClock(page, Date.parse(NOW) - Date.now());
        const pages = new ArrivalPages(page, stock.system.webUrl);
        await pages.open('stock/receipt');
        await pages.fillReceipt(USER.name, { name: WAREHOUSE_NAME }, ...ITEMS.map((item) => ({ item, quantity: '9,5', price: '360' })));
        await act?.(pages);
        await pages.expectText(landmark);
        await expectInPlace(page, name);
      });
    }
  });
}
