import type { Page } from '@playwright/test';

import type { PageLine } from '../../support/page-line.js';
import { type ChartName, DAY_INCOMPLETE, MorningPages, NOT_FOR_PEOPLE, shownKopecks, ZERO } from '../../support/morning-pages.js';
import { chartDayBefore, DAY, DAY_WITHOUT_SHIFT, FULL, INCOMPLETE_DAY, morningOfOne, NO_TARGET, S5, THREE } from '../../support/prepared-morning.js';
import { dayAfter } from '../../support/kitchen-api.js';
import { PHONE_WIDTH } from '../../support/readability.js';
import { shownFoodCost, shownSum } from '../../support/sales-pages.js';
import { expect, test } from '../../support/sales-system.js';
import { shownDay } from '../../support/shifts-page.js';
import type { StockSystem } from '../../support/stock-system.js';

/** Three charts of 28 days: with a mouse, a finger, the keyboard and a screen reader. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const NAMES: readonly ChartName[] = ['overspend', 'foodCost', 'revenue'];
const DAYS = 28;

async function open(page: Page, pageLine: PageLine, stock: StockSystem, morning: object = morningOfOne(S5)): Promise<MorningPages> {
  pageLine.answerWith({ ...FULL, '/api/morning': morning });
  const pages = new MorningPages(page, stock.system.webUrl);
  await pages.openMorning();
  await pages.expectText(shownSum('4500'));
  return pages;
}

/** What the chart has to say about so many days before yesterday. Days of one chart have different values. */
function valueOf(name: ChartName, back: number): RegExp {
  const { overspend, foodCost, revenue } = chartDayBefore(back);
  if (name === 'overspend') return shownKopecks(overspend ?? '');
  return name === 'foodCost' ? shownFoodCost(Number(foodCost).toFixed(1)) : shownSum(revenue ?? '');
}

/** The middle of the column of a day. The chart may have a little room at its sides. */
async function pointOf(pages: MorningPages, name: ChartName, back: number): Promise<{ readonly x: number; readonly y: number }> {
  const { x, y, width, height } = await pages.chartBox(name);
  return { x: x + (width * (DAYS - back - 0.5)) / DAYS, y: y + height / 2 };
}

for (const name of NAMES) {
  test(`${name}: says to a screen reader what it shows`, async ({ page, pageLine, stock }) => {
    const pages = await open(page, pageLine, stock);
    const spoken = await pages.spoken(name);
    expect(spoken, 'which days').toMatch(/28 (дн|дней)|с \d{1,2} [а-я]+.* (по|до) /i);
    expect(spoken, 'and more than a name: a figure').toMatch(/\d ?(₽|%)/);
    expect(spoken).not.toMatch(NOT_FOR_PEOPLE);
  });

  test(`${name}: a mouse reads the value of a day, and the day itself`, async ({ page, pageLine, stock }) => {
    const pages = await open(page, pageLine, stock);
    for (const back of [6, 13]) {
      const { x, y } = await pointOf(pages, name, back);
      await page.mouse.move(x - 3, y - 3);
      await page.mouse.move(x, y);
      await pages.expectEverywhere([valueOf(name, back), shownDay(dayAfter(DAY, -back))], `${back} days before, under the mouse`);
    }
  });

  test(`${name}: the arrow keys go from day to day, also over days without a figure`, async ({ page, pageLine, stock }) => {
    const pages = await open(page, pageLine, stock);
    await pages.focusChart(name);
    // Wherever the keys begin, at the end of the way to the left and back stands a known day.
    for (let step = 0; step < DAYS + 2; step += 1) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');
    await pages.expectEverywhere([valueOf(name, 1), shownDay(dayAfter(DAY, -1))], 'the day before yesterday');

    await page.keyboard.press('ArrowLeft');
    await pages.expectEverywhere([shownDay(dayAfter(DAY, -DAY_WITHOUT_SHIFT)), /не было|нет (смен|данных)|не работал/i], 'nobody has worked on that day');
    expect(await pages.everything(), 'and that is no 0').not.toMatch(ZERO);

    await page.keyboard.press('ArrowLeft');
    await pages.expectEverywhere([valueOf(name, INCOMPLETE_DAY), shownDay(dayAfter(DAY, -INCOMPLETE_DAY)), ...(name === 'revenue' ? [] : [DAY_INCOMPLETE])], 'a part of that day has no cost');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await pages.expectEverywhere([valueOf(name, 1)], 'and back');
  });
}

test.describe('with a finger', () => {
  test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true });
  for (const name of NAMES) {
    test(`${name}: a tap reads the value of the day`, async ({ page, pageLine, stock }) => {
      const pages = await open(page, pageLine, stock);
      const { x, y } = await pointOf(pages, name, 10);
      await page.touchscreen.tap(x, y);
      await pages.expectEverywhere([valueOf(name, 10), shownDay(dayAfter(DAY, -10))], 'under the finger');
      await expect(page, 'the page is still the same').toHaveURL(stock.system.webUrl);
    });
  }
});

test('without a target the chart of the food cost stays, and nothing is said about an overspend of these days', async ({ page, pageLine, stock }) => {
  const pages = await open(page, pageLine, stock, morningOfOne(NO_TARGET, { target: null }));
  const { x, y } = await pointOf(pages, 'foodCost', 6);
  await page.mouse.move(x, y);
  await pages.expectEverywhere([valueOf('foodCost', 6)], 'the food cost needs no target');
  expect(await pages.everything()).not.toMatch(ZERO);
});

test('a day at a time belongs to one chart: what the mouse reads in one does not stay when it goes to another', async ({ page, pageLine, stock }) => {
  const pages = await open(page, pageLine, stock);
  const first = await pointOf(pages, 'foodCost', 6);
  await page.mouse.move(first.x, first.y);
  await pages.expectEverywhere([valueOf('foodCost', 6)], 'in the first chart');
  const second = await pointOf(pages, 'revenue', 13);
  await page.mouse.move(second.x, second.y);
  await pages.expectEverywhere([valueOf('revenue', 13)], 'in the second one');
});

test('new figures come into the charts too', async ({ page, pageLine, stock }) => {
  const pages = await open(page, pageLine, stock);
  const before = await pages.spoken('overspend');
  pageLine.answerWith({ '/api/morning': THREE });
  await expect.poll(() => pages.spoken('overspend'), { timeout: 15_000 }).not.toBe(before);
});
