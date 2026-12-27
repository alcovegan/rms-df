import type { Page } from '@playwright/test';

import { ANY_COUNT, ArrivalPages, BEFORE_AND_AFTER, BEFORE_COUNT, CHOOSE_EARLIER, COUNTED, IN_OPENING_BALANCE, MOSCOW, NOT_COUNTED_THEN, NOT_MORE, OPENED_LATELY, SIDE_MATTERS, TIME_OF_ARRIVAL, together } from '../../support/arrival-pages.js';
import { BELOW_ZERO, COOKING, CountPages, MISTYPED, NOT_FOR_PEOPLE, RECEIPT } from '../../support/count-pages.js';
import type { CountedItem } from '../../support/counted-items-api.js';
import type { PageLine } from '../../support/page-line.js';
import { giveOwnClock } from '../../support/phone-clock.js';
import { answersWith, CHICKEN, countedItem, EGG, LONG, NOW, recordedWith, SALT, USER, WAREHOUSE_NAME } from '../../support/prepared-arrivals.js';
import { FULL as COUNTS, FULL_COUNT, FULL_COUNT_ID, LACKING_SAUCE_ID } from '../../support/prepared-counts.js';
import { DIFFERENT_ORDER, JOURNAL, OFF_RECEIPT } from '../../support/prepared-purchases.js';
import { findSmallButtons, measureTextContrast, measureWidth, MIN_BUTTON_SIZE, MIN_CONTRAST, PHONE_WIDTH } from '../../support/readability.js';
import { expect, test } from '../../support/shortages-system.js';
import { shownChange, shownQuantity, WAREHOUSE } from '../../support/stock-pages.js';
import type { StockSystem } from '../../support/stock-system.js';

/** What the pages say and how they look on a phone (S51). The answers of the server are put together here. */
test.describe.configure({ mode: 'default', timeout: 60_000 });
test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true, timezoneId: MOSCOW, contextOptions: { reducedMotion: 'reduce' } });

const COLOR_SCHEMES = ['light', 'dark'] as const;
type Item = typeof CHICKEN;

async function openReceipt(stock: StockSystem, page: Page, line: PageLine, items: readonly Item[], counted: readonly CountedItem[] = [], answers: Readonly<Record<string, unknown>> = {}): Promise<ArrivalPages> {
  line.answerWith({ ...answersWith(...counted), ...answers });
  await giveOwnClock(page, Date.parse(NOW) - Date.now());
  const pages = new ArrivalPages(page, stock.system.webUrl);
  await pages.open('stock/receipt');
  await pages.fillReceipt(USER.name, { name: WAREHOUSE_NAME }, ...items.map((item) => ({ item, quantity: '9,5', price: '360' })));
  return pages;
}

test('below the typed moment stands how long ago it was, so that a wrong day is seen', async ({ page, pageLine, stock }) => {
  const pages = await openReceipt(stock, page, pageLine, [CHICKEN]);
  await pages.chooseWhen('earlier');
  // It is 27 December, 19:00.
  for (const [local, words] of [
    ['2026-12-27T17:00', /2 часа назад/i],
    ['2026-12-27T18:35', /25 минут назад/i],
    ['2026-12-26T18:00', /вчера/i],
    ['2026-12-24T19:00', /3 дня назад/i],
  ] as const) {
    await pages.typeMoment(local);
    await expect.poll(async () => (await pages.textsNearMoment()).join(' ').replaceAll(/\s+/g, ' '), local).toMatch(words);
  }
  await pages.expectNoText(NOT_FOR_PEOPLE);
});

test('counted since: the day and the time of that count, the stock by it, and no number that never was', async ({ page, pageLine, stock }) => {
  const answer = recordedWith({ item: CHICKEN, quantity: '12', averagePrice: '357.04', countedAfter: '2026-12-26T11:00:00.000Z' }, { item: EGG, quantity: '39.5', averagePrice: '12.00', countedAfter: null });
  const pages = await openReceipt(stock, page, pageLine, [CHICKEN, EGG], [], { 'POST /api/goods-receipts': answer });
  await pages.cameAt('2026-12-26T08:30');
  await pages.mainButton.tap();

  await pages.expectText(together(/привезли/i, /26 декабря[^.\d]{0,5}0?8:30/));
  const row = await pages.waitForBlock([/Куриное филе/, shownQuantity('12'), NOT_MORE]);
  expect(row.text).toMatch(together(COUNTED, /(26 декабря|вчера)[^.\d]{0,5}14:00/i));
  // 12 - 9.5: a number that nobody has ever counted or recorded.
  expect(row.text).not.toMatch(shownQuantity('2.5'));
  expect(row.text).toMatch(/на складе[^.\d]{0,10}12 кг/i);
  expect(row.text).not.toMatch(BEFORE_AND_AFTER);
  expect(row.text).toMatch(NOT_COUNTED_THEN);
  const eggs = await pages.waitForBlock([/Яйцо/, shownQuantity('39.5', 'piece')]);
  expect(eggs.text).toMatch(shownChange('30', { quantity: '39.5', cost: '0', averagePrice: null }, 'piece'));
  expect(eggs.text).not.toMatch(NOT_MORE);
  await pages.expectNoText(NOT_FOR_PEOPLE);
});

test('an answer from before this ticket has no word about a count, and the page has none either', async ({ page, pageLine, stock }) => {
  const pages = await openReceipt(stock, page, pageLine, [CHICKEN], [], { 'POST /api/goods-receipts': recordedWith({ item: CHICKEN, quantity: '13.5' }) });
  await pages.mainButton.tap();

  await pages.expectText(shownChange('4', { quantity: '13.5', cost: '4820', averagePrice: '357.04' }));
  await pages.expectNoText(NOT_MORE);
  await pages.expectNoText(ANY_COUNT);
  await pages.expectNoText(NOT_FOR_PEOPLE);
});

test.describe('what the pages of a count say about a forgotten receipt', () => {
  test('the form: it can be recorded later too, with the time when the goods came', async ({ page, pageLine, stock }) => {
    pageLine.answerWith(COUNTS);
    const pages = new CountPages(page, stock.system.webUrl);
    await pages.openCount();
    await pages.choose(WAREHOUSE, WAREHOUSE_NAME);
    await expect(pages.fields.first()).toBeVisible();

    const words = await pages.waitForBlock([RECEIPT, TIME_OF_ARRIVAL]);
    expect(words.top, 'above the list').toBeLessThan((await pages.fields.first().boundingBox())?.y ?? 0);
    await pages.expectNoText(MISTYPED);
  });

  test('a result below zero: goods get a receipt with its time, and a second count only if it is recorded already; a preparation keeps its advice', async ({ page, pageLine, stock }) => {
    pageLine.answerWith(COUNTS);
    const pages = new CountPages(page, stock.system.webUrl);
    await pages.openResult(FULL_COUNT_ID);
    const goods = await pages.waitForBlock([BELOW_ZERO, RECEIPT, TIME_OF_ARRIVAL]);
    // Whoever records it once more would buy the goods twice.
    expect(goods.text).toMatch(/если[^.]*уже[^.]*запис[^.]*(ещё раз|заново|снова)/i);
    expect(goods.text, 'and not the advice for a typing mistake').not.toMatch(/журнал/i);

    await pages.openResult(LACKING_SAUCE_ID);
    const sauce = await pages.waitForBlock([BELOW_ZERO, COOKING, MISTYPED]);
    expect(sauce.text, 'a cooking has no such field').not.toMatch(TIME_OF_ARRIVAL);
  });
});

test('the stock below zero: a forgotten receipt is recorded with the time when the goods came', async ({ page, pageLine, stock }) => {
  const { id: stockItemId, ...chicken } = CHICKEN;
  pageLine.answerWith({ ...answersWith(), '/api/warehouses/*': { items: [{ stockItemId, ...chicken, quantity: '-2', cost: '-700', averagePrice: '350.00' }] } });
  const pages = new ArrivalPages(page, stock.system.webUrl);
  await pages.open('stock');

  await pages.waitForBlock([/прода[а-яё]+ больше/i, RECEIPT, COOKING, TIME_OF_ARRIVAL]);
});

test('a moment of another year is told with its year wherever it is shown, one of this year without it', async ({ page, pageLine, stock }) => {
  // Whoever has typed 2025 for 2026 would never find it otherwise.
  const happenedAt = '2025-12-27T17:51:00.000Z';
  const [entry] = JOURNAL.entries;
  const [first, second] = DIFFERENT_ORDER.receipts;
  pageLine.answerWith({
    ...answersWith(),
    '/api/purchase-orders': { orders: [{ ...DIFFERENT_ORDER, receipts: [{ ...first, happenedAt }, second] }] },
    '/api/off-agreement-receipts': { receipts: [{ ...OFF_RECEIPT, happenedAt: '2025-11-05T06:30:00.000Z' }] },
    '/api/audit-log': { hasOlder: false, entries: [{ ...entry, at: '2026-12-26T09:00:00.000Z', happenedAt }] },
    [`/api/stock-counts/${FULL_COUNT_ID}`]: { ...FULL_COUNT, happenedAt },
  });
  await giveOwnClock(page, Date.parse(NOW) - Date.now());
  const pages = new CountPages(page, stock.system.webUrl);
  const lastYear = /27 декабря 2025( г\.?)?(,| в|, в)? 20:51/i;

  await pages.openPurchases();
  await pages.expectText(lastYear);
  await pages.expectText(/5 ноября 2025( г\.?)?(,| в|, в)? 0?9:30/i);
  await pages.expectText(/25 декабря(,| в|, в)? 10:42/i);
  await pages.open('journal');
  await pages.expectText(lastYear);
  await pages.expectText(/26 декабря(,| в|, в)? 12:00/i);
  await pages.openResult(FULL_COUNT_ID);
  await pages.expectText(lastYear);
});

test.describe('S51: phone, contrast and themes', () => {
  const opened = (item: Item) => countedItem(item, { openedAt: '2026-12-27T09:00:00.000Z' });
  const recent = (item: Item) => countedItem(item, { openedAt: '2026-12-24T07:00:00.000Z', lastCountedAt: '2026-12-27T11:00:00.000Z' });
  interface View {
    readonly items: readonly Item[];
    readonly counted?: readonly CountedItem[];
    readonly act?: (pages: ArrivalPages) => Promise<void>;
    readonly landmark: RegExp;
  }
  const VIEWS: Readonly<Record<string, View>> = {
    'counted already, with long names': { items: [LONG, EGG, CHICKEN, SALT], counted: [LONG, EGG, CHICKEN, SALT].map(recent), landmark: CHOOSE_EARLIER },
    'opened lately, with long names': { items: [LONG, EGG, CHICKEN, SALT], counted: [LONG, EGG, CHICKEN, SALT].map(opened), landmark: OPENED_LATELY },
    'a moment before the count, with long names': { items: [LONG, EGG, CHICKEN, SALT], counted: [LONG, EGG, CHICKEN, SALT].map(recent), act: (pages) => pages.cameAt('2026-12-26T19:00'), landmark: BEFORE_COUNT },
    'no moment yet, and what matters': { items: [LONG], counted: [recent(LONG)], act: (pages) => pages.chooseWhen('earlier'), landmark: SIDE_MATTERS },
    'no moment': {
      items: [CHICKEN],
      async act(pages) {
        await pages.chooseWhen('earlier');
        if (await pages.mainButton.isEnabled()) await pages.mainButton.tap();
      },
      landmark: /когда привезли/i,
    },
    'there before RMS': { items: [LONG, EGG], counted: [LONG, EGG].map(recent), act: (pages) => pages.cameAt('2026-12-24T09:30'), landmark: IN_OPENING_BALANCE },
    'recorded and counted since': {
      items: [LONG, EGG],
      async act(pages) {
        await pages.cameAt('2026-12-26T08:30');
        await pages.mainButton.tap();
      },
      landmark: NOT_MORE,
    },
  };

  for (const [name, { items, counted = [], act, landmark }] of Object.entries(VIEWS)) {
    test(`readable at ${PHONE_WIDTH} px in both themes: ${name}`, async ({ page, pageLine, stock }) => {
      const answer = recordedWith(...items.map((item) => ({ item, quantity: '999999.999', countedAfter: '2026-12-26T11:00:00.000Z' })));
      const pages = await openReceipt(stock, page, pageLine, items, counted, { 'POST /api/goods-receipts': answer });
      await act?.(pages);
      await pages.expectText(landmark);

      const { viewportWidth, contentWidth, cutTexts } = await measureWidth(page);
      expect.soft(viewportWidth, 'the page must use the width of the phone').toBe(PHONE_WIDTH);
      expect.soft(contentWidth, 'no horizontal scroll').toBeLessThanOrEqual(PHONE_WIDTH);
      expect.soft(cutTexts, 'no text outside of the screen').toEqual([]);
      expect.soft(await findSmallButtons(page), 'buttons smaller than 44x44').toEqual([]);
      if (landmark !== NOT_MORE) {
        const targets = [await pages.target('now'), await pages.target('earlier'), ...(await pages.momentFields.all())];
        for (const target of targets) expect.soft((await target.boundingBox())?.height, 'a finger has to hit it').toBeGreaterThanOrEqual(MIN_BUTTON_SIZE);
        for (const field of await pages.momentFields.all()) {
          const box = await field.boundingBox();
          expect.soft((box?.x ?? 0) + (box?.width ?? Infinity), 'a field does not stick out').toBeLessThanOrEqual(PHONE_WIDTH);
        }
      }
      for (const colorScheme of COLOR_SCHEMES) {
        await page.emulateMedia({ colorScheme });
        const contrasts = await measureTextContrast(page);
        expect.soft(contrasts.length, 'the page has text to measure').toBeGreaterThan(0);
        expect.soft(contrasts.filter(({ ratio }) => ratio < MIN_CONTRAST), `text with low contrast in the ${colorScheme} theme`).toEqual([]);
        await test.info().attach(`${name}, ${colorScheme}`, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
      }
    });
  }
});
