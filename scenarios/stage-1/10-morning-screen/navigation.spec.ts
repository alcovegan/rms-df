import { MorningPages, OVERSPENT } from '../../support/morning-pages.js';
import { DAY, DEAR_ID, FULL } from '../../support/prepared-morning.js';
import { PHONE_WIDTH } from '../../support/readability.js';
import { expect, test } from '../../support/sales-system.js';
import { ShiftsPage } from '../../support/shifts-page.js';
import { StatusPage } from '../../support/status-page.js';

/** The bare address belongs to the morning now. These scenarios stand in the place of three earlier ones, see README. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const MORNING = 'Утро';
const OTHERS = ['Склад', 'Рецептуры', 'Журнал', 'Смены'];

test('the bare address of RMS shows the morning and stays as it is', async ({ page, pageLine, stock }) => {
  pageLine.answerWith(FULL);
  const pages = new MorningPages(page, stock.system.webUrl);
  await pages.openMorning();
  await pages.expectText(OVERSPENT);
  await expect(page).toHaveURL(stock.system.webUrl);
  await pages.expectNoText(/система работает/i);
  await expect(page).toHaveTitle(/утро/i);
});

test('the navigation joins the morning, «Смены» and «Состояние системы», without loading the page again', async ({ page, pageLine, stock }) => {
  pageLine.answerWith(FULL);
  const pages = new MorningPages(page, stock.system.webUrl);
  const [statusPage, shiftsPage] = [new StatusPage(page), new ShiftsPage(page)];
  await pages.openMorning();
  await statusPage.markAsLoadedOnce();
  await page.getByRole('link', { name: 'Смены', exact: true }).click();
  await expect(shiftsPage.heading).toBeVisible();
  await expect(page).toHaveURL(`${stock.system.webUrl}shifts`);

  await page.getByRole('link', { name: 'Состояние системы' }).click();
  await statusPage.expectState('working');
  await expect(page).toHaveURL(stock.system.statusPageUrl);
  await expect(shiftsPage.heading).toHaveCount(0);

  await page.getByRole('link', { name: MORNING, exact: true }).click();
  await pages.expectText(OVERSPENT);
  await expect(page).toHaveURL(stock.system.webUrl);
  await page.goBack();
  await statusPage.expectState('working');
  await statusPage.expectNotReloaded();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true });

  test('«Утро» is the first name, every name can be read and hit, and the open page is marked', async ({ page, pageLine, stock }) => {
    pageLine.answerWith(FULL);
    const pages = new MorningPages(page, stock.system.webUrl);
    await pages.openMorning();
    const navigation = page.getByRole('banner');
    const names = await navigation.getByRole('link').evaluateAll((links) => links.map((one) => one.getAttribute('aria-label') ?? one.textContent?.trim() ?? ''));
    expect(names[0], `the first of ${names.join(', ')}`).toBe(MORNING);
    // Later tickets may add names, so the list need not be complete.
    expect(names).toEqual(expect.arrayContaining([MORNING, ...OTHERS, 'Состояние системы']));
    for (const name of [MORNING, ...OTHERS]) {
      const link = navigation.getByRole('link', { name, exact: true });
      const width = await link.getByText(name, { exact: true }).or(link).last().evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return range.getBoundingClientRect().width;
      });
      expect(width, `«${name}» is written out`).toBeGreaterThan(30);
      await expect(link).toBeInViewport({ ratio: 1 });
    }
    const boxes: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }[] = [];
    for (const link of await navigation.getByRole('link').all()) {
      const box = await link.boundingBox();
      if (!box) throw new Error('Every name is on the screen');
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      boxes.push(box);
    }
    const isApart = (one: (typeof boxes)[number], other: (typeof boxes)[number]) =>
      one.x + one.width <= other.x + 1 || other.x + other.width <= one.x + 1 || one.y + one.height <= other.y + 1 || other.y + other.height <= one.y + 1;
    const overlapping = boxes.some((one, index) => boxes.slice(index + 1).some((other) => !isApart(one, other)));
    expect(overlapping, 'no name stands on another one').toBe(false);
    await expect(navigation.getByRole('link', { name: MORNING, exact: true })).toHaveAttribute('aria-current', /page|true/);
  });

  test('the day of a venue and its plan belong to the morning', async ({ page, pageLine, stock }) => {
    pageLine.answerWith(FULL);
    const pages = new MorningPages(page, stock.system.webUrl);
    const morning = page.getByRole('banner').getByRole('link', { name: MORNING, exact: true });
    for (const open of [() => pages.openVenueDay(DEAR_ID, DAY), () => pages.openPlan(DEAR_ID)]) {
      await open();
      await expect(morning).toHaveAttribute('aria-current', /page|true/);
    }
    await pages.open('recipes');
    await expect(morning, 'and no other page does').not.toHaveAttribute('aria-current', /page|true/);
    await expect(page.getByRole('banner').getByRole('link', { name: 'Рецептуры', exact: true })).toHaveAttribute('aria-current', /page|true/);
    await morning.tap();
    await expect(page).toHaveURL(stock.system.webUrl);
  });
});
