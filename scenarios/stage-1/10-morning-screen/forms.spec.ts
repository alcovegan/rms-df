import { setTimeout as sleep } from 'node:timers/promises';

import type { Page } from '@playwright/test';

import { CLEAR } from '../../support/count-pages.js';
import { dayAfter } from '../../support/kitchen-api.js';
import { targetOf } from '../../support/morning-api.js';
import { MorningPages, shownPercent } from '../../support/morning-pages.js';
import { expect, test, Venue } from '../../support/morning-system.js';
import { PHONE_WIDTH } from '../../support/readability.js';
import { WHO } from '../../support/stock-pages.js';
import { ANNA, OLGA } from '../../support/stock-system.js';

/** The form of the target promises what all forms promise: once, whatever happens to the answer, and nothing typed is lost. */
test.describe.configure({ mode: 'default', timeout: 90_000 });
test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true });

const SECOND_ANSWER_MS = 1_000;
const SILENT_SERVER_TIMEOUT_MS = 20_000;

async function fillForm(page: Page, venue: Venue, percent = '13'): Promise<MorningPages> {
  const pages = new MorningPages(page, venue.trade.stock.system.webUrl);
  await pages.openPlan(venue.id);
  await pages.choose(WHO, OLGA);
  await pages.target.fill(percent);
  return pages;
}

const recorded = async (venue: Venue) => (await venue.api.targetEntries(venue)).length;

async function expectEditable(pages: MorningPages, isEditable: boolean): Promise<void> {
  await expect.poll(() => pages.target.isEditable(), { timeout: SILENT_SERVER_TIMEOUT_MS }).toBe(isEditable);
  await expect.poll(() => pages.isChoiceOpen(WHO)).toBe(isEditable);
}

for (const trouble of ['answer lost', 'server silent', 'server hangs', 'proxy answers', 'database down'] as const) {
  test(`${trouble}: the target can be repeated but not changed, also after loading the page again, and counts once`, async ({ page, pageLine, venue }) => {
    const pages = await fillForm(page, venue);
    pageLine.breakFor('documents', trouble);
    await pages.mainButton.tap();
    await expectEditable(pages, false);
    await expect(pages.mainButton).toBeEnabled({ timeout: SILENT_SERVER_TIMEOUT_MS });
    await pages.expectText(/повтор/i);
    await expect(pages.action(CLEAR), 'nobody knows yet whether it is recorded').toHaveCount(0);
    await expect(page, 'nobody is sent away before it is recorded').toHaveURL(/\/plan$/);
    expect(await recorded(venue)).toBe(trouble === 'answer lost' ? 1 : 0);
    pageLine.repair();

    await pages.openPlan(venue.id);
    await expectEditable(pages, false);
    await expect(pages.target).toHaveValue('13');
    await pages.mainButton.tap();

    await expect(page).toHaveURL(venue.trade.stock.system.webUrl);
    expect(await recorded(venue)).toBe(1);
    expect((await venue.shown()).target).toBe('13');
    const [first, second, ...more] = pageLine.sent;
    expect(more).toEqual([]);
    expect(second, 'the same target').toEqual(first);
    expect(first).toMatchObject({ path: '/api/food-cost-targets', body: { venueId: venue.id, percent: '13' } });
    await pages.openPlan(venue.id);
    await expect(pages.target, 'it is done').not.toHaveValue(/13.+/);
    await expectEditable(pages, true);
  });
}

test('two quick taps record it once', async ({ page, pageLine, venue }) => {
  const pages = await fillForm(page, venue);
  const box = await pages.mainButton.boundingBox();
  if (!box) throw new Error('The button is on the screen');
  const release = pageLine.hold();
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  release();
  await expect(page).toHaveURL(venue.trade.stock.system.webUrl);
  await sleep(SECOND_ANSWER_MS);
  expect(await recorded(venue)).toBe(1);
  for (const sent of pageLine.sent) expect(sent, 'if there is a second one, it is the same').toEqual(pageLine.sent[0]);
});

test('a mistake is told beside the field, what was typed stays, and nothing is sent', async ({ page, pageLine, venue }) => {
  const pages = await fillForm(page, venue);
  for (const wrong of ['0', '-1', '100,1', '13,55', 'тринадцать', '']) {
    await pages.target.fill(wrong);
    if (await pages.mainButton.isEnabled()) await pages.mainButton.tap();
    await expect(pages.target, wrong).toHaveValue(wrong);
    await expect(pages.target, wrong).toHaveAttribute('aria-invalid', 'true');
    const near = (await pages.textsNear(pages.target)).join(' ');
    expect(near.replace(/план фудкоста[^.]{0,5}/i, ''), `${wrong}: said right there`).toMatch(/[а-яё]{4,}/i);
  }
  expect(pageLine.sent).toEqual([]);

  await pages.target.fill('13,5');
  await expect(pages.target).not.toHaveAttribute('aria-invalid', 'true');
  await pages.mainButton.tap();
  await expect(page).toHaveURL(venue.trade.stock.system.webUrl);
  expect((await venue.shown()).target, 'a comma is a point').toBe('13.5');
});

test('without a person nothing is sent, and the page says what is missing', async ({ page, pageLine, venue }) => {
  const pages = new MorningPages(page, venue.trade.stock.system.webUrl);
  await pages.openPlan(venue.id);
  await pages.target.fill('13');
  const before = await pages.text();
  if (await pages.mainButton.isEnabled()) await pages.mainButton.tap();
  await expect.poll(() => pages.text()).not.toBe(before);
  expect(pageLine.sent).toEqual([]);
  await expect(pages.target).toHaveValue('13');
});

test('a draft survives another page and a new load, and belongs to its venue', async ({ page, venue, trade }) => {
  const other = new Venue(trade);
  const pages = await fillForm(page, venue, '17');
  await pages.goTo('journal');
  await page.goBack();
  await expect(pages.target).toHaveValue('17');
  await pages.openPlan(venue.id);
  await expect(pages.target).toHaveValue('17');
  expect(await pages.chosen(WHO)).toContain(OLGA);

  await pages.openPlan(other.id);
  await expect(pages.target, 'nobody has typed anything for this one').not.toHaveValue('17');
  await pages.expectText(new RegExp(other.name));
});

test('the page says what is in force and since when the new one holds', async ({ page, venue }) => {
  const pages = new MorningPages(page, venue.trade.stock.system.webUrl);
  await pages.openPlan(venue.id);
  await pages.expectText(new RegExp(venue.name));
  await pages.expectText(/вчера/i);
  await pages.expectNoText(/\d ?%/);
  await venue.plan('27.5');
  await pages.openPlan(venue.id);
  await pages.expectText(shownPercent('27.5'));
  await expect(pages.main.locator('a[href="/"], button').first()).toBeVisible();
});

test('the page says what becomes of the earlier days: the first plan and its correction count for them too, a later one does not', async ({ page, day, venue }) => {
  const pages = new MorningPages(page, venue.trade.stock.system.webUrl);
  await pages.openPlan(venue.id);
  await pages.expectEarlierDays('follow');
  await pages.choose(WHO, OLGA);
  await pages.target.fill('31');
  await pages.mainButton.tap();
  await expect(page).toHaveURL(venue.trade.stock.system.webUrl);

  await pages.openPlan(venue.id);
  await pages.expectText(shownPercent('31'));
  await pages.expectEarlierDays('follow');
  await pages.choose(WHO, OLGA);
  await pages.target.fill('13');
  await pages.mainButton.tap();
  await expect(page).toHaveURL(venue.trade.stock.system.webUrl);
  expect((await venue.shown()).days.map(({ target }) => target), 'what the page has said').toEqual(Array.from({ length: 28 }, () => '13'));

  venue.planSince('20', dayAfter(day, -3));
  await pages.openPlan(venue.id);
  await pages.expectEarlierDays('stay');
});

test('an id that is taken by another target: told in words, and it can go under a new one', async ({ page, pageLine, venue, stock }) => {
  const pages = await fillForm(page, venue);
  pageLine.breakFor('documents', 'server silent');
  await pages.mainButton.tap();
  await expectEditable(pages, false);
  const id = String(pageLine.sent[0]?.body['id']);
  await venue.api.sendTarget(targetOf(venue, '20', id), await stock.user(ANNA));
  pageLine.repair();

  await pages.mainButton.tap();
  await pages.expectText(/уже/i);
  await pages.expectNoText(/[a-z]+_[a-z]+/);
  await expect(pages.target).toHaveValue('13');
  await pages.action(/как нов|новый номер|нов(ая|ый|ое|ую) (план|запис|документ)/i).first().tap();
  if (await pages.mainButton.isVisible()) await pages.mainButton.tap();

  await expect(page).toHaveURL(venue.trade.stock.system.webUrl);
  expect((await venue.shown()).target).toBe('13');
  expect(pageLine.sent.at(-1)?.body['id']).not.toBe(id);
});

test('an unknown venue has no form', async ({ page, stock }) => {
  const pages = new MorningPages(page, stock.system.webUrl);
  await pages.openPlan('01990000-0000-4000-8000-00000000dead');
  await pages.expectText(/нет такого заведения|такого заведения нет|заведение не найдено|не знает/i);
  await expect(pages.target).toHaveCount(0);
});
