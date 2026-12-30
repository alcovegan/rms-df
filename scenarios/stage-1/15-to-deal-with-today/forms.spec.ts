import { setTimeout as sleep } from 'node:timers/promises';

import type { Page } from '@playwright/test';

import { shownFound } from '../../support/count-pages.js';
import { PHONE_WIDTH } from '../../support/readability.js';
import { CHANGED_MEANWHILE, LONG_LIST_UPDATE_TIMEOUT_MS, WHO_REVIEWED } from '../../support/shortages-pages.js';
import { PAGE_UPDATE_TIMEOUT_MS } from '../../support/status-page.js';
import type { StockItem } from '../../support/stock-api.js';
import { ANNA, OLGA } from '../../support/stock-system.js';
import { riseReviewOf } from '../../support/to-deal-with-api.js';
import { RISES_DONE, SEE_AGAIN, shownNewPrice, ToDealWithPages } from '../../support/to-deal-with-pages.js';
import { type Desk, expect, test } from '../../support/to-deal-with-system.js';

/** The mark promises what all forms promise: once, whatever happens to the answer. The list on the page is that of the running system. */
test.describe.configure({ mode: 'default', timeout: 90_000 });
test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true, timezoneId: 'Europe/Moscow' });

const SECOND_ANSWER_MS = 1_000;
const SILENT_SERVER_TIMEOUT_MS = 20_000;
/** Long before a held question is given up. */
const AT_ONCE_MS = 2_000;

/** 200, 205 and 300 roubles more. */
async function threeDearer(desk: Desk): Promise<{ readonly oil: StockItem; readonly salt: StockItem; readonly rice: StockItem }> {
  return { oil: await desk.item(['100', '120'], '10', 'l'), salt: await desk.item(['100', '120.5']), rice: await desk.item(['100', '130']) };
}

async function choose(page: Page, desk: Desk, person: string, ...items: readonly StockItem[]): Promise<ToDealWithPages> {
  const pages = new ToDealWithPages(page, desk.shop.trade.stock.system.webUrl);
  await pages.openRises();
  await pages.choose(WHO_REVIEWED, person);
  for (const item of items) await pages.checkbox(item).check();
  return pages;
}

/** Whether a person can choose something else: another person or another item. */
async function expectEditable(pages: ToDealWithPages, item: StockItem, isEditable: boolean): Promise<void> {
  await expect.poll(() => pages.isChoiceOpen(WHO_REVIEWED), { timeout: SILENT_SERVER_TIMEOUT_MS }).toBe(isEditable);
  const checkbox = pages.checkbox(item);
  await expect.poll(async () => (await checkbox.count()) > 0 && (await checkbox.isEnabled())).toBe(isEditable);
}

/** These rises as RMS tells them now. */
async function seen(desk: Desk, ...items: readonly StockItem[]) {
  const { priceRises } = await desk.shown();
  return priceRises.filter(({ stockItemId }) => items.some(({ id }) => id === stockItemId));
}

test('two of three are reviewed: said so, they are gone, the third one stays, and the list goes on at once', async ({ page, pageLine, desk }) => {
  const { oil, salt, rice } = await threeDearer(desk);
  const open = await seen(desk, oil, salt);
  const pages = await choose(page, desk, OLGA, oil, salt);
  await pages.expectChoice(2, '405.00');
  const before = await pages.lines();
  await pages.mainButton.tap();

  await pages.expectNews(before, RISES_DONE);
  await expect(pages.checkbox(oil)).toHaveCount(0);
  await expect(pages.checkbox(salt)).toHaveCount(0);
  await expect(pages.checkbox(rice)).toBeVisible();
  await expect(pages.checkbox(rice)).not.toBeChecked();
  await pages.expectNoChoice();
  desk.rememberReview(open);
  await desk.check('the rice is still open');
  expect(pageLine.sent).toHaveLength(1);
  const [first] = pageLine.sent;
  expect(first).toMatchObject({ path: '/api/price-rise-reviews' });
  expect(first?.body['priceRises']).toHaveLength(2);
  expect(first?.body['priceRises']).toEqual(expect.arrayContaining([...riseReviewOf(open).priceRises]));
  expect((await desk.api.entriesAbout(oil)).map(({ userName }) => userName)).toEqual([OLGA]);

  const ofRice = await seen(desk, rice);
  await pages.checkbox(rice).check();
  if (!(await pages.chosen(WHO_REVIEWED)).includes(OLGA)) await pages.choose(WHO_REVIEWED, OLGA);
  await pages.mainButton.tap();
  await expect(pages.checkbox(rice)).toHaveCount(0);
  desk.rememberReview(ofRice);
  await desk.expectNothing('all three');
  expect(pageLine.sent[1]?.body['id'], 'another review').not.toBe(first?.body['id']);
});

for (const trouble of ['answer lost', 'server hangs', 'database down'] as const) {
  test(`${trouble}: the review can be repeated but not changed, also after loading the page again, and counts once`, async ({ page, pageLine, desk }) => {
    const { oil, salt, rice } = await threeDearer(desk);
    const open = await seen(desk, oil, salt);
    const pages = await choose(page, desk, OLGA, oil, salt);
    pageLine.breakFor('documents', trouble);
    await pages.mainButton.tap();
    await expect(pages.mainButton).toHaveText(/повтор/i, { timeout: SILENT_SERVER_TIMEOUT_MS });
    await expectEditable(pages, rice, false);
    await pages.expectText(/неизвестно|не ответил|нет ответа|не отвечает|недоступн/i);
    expect(await desk.api.entriesAbout(oil)).toHaveLength(trouble === 'answer lost' ? 1 : 0);
    pageLine.repair();

    await pages.openRises();
    await expect(pages.mainButton).toHaveText(/повтор/i);
    await expectEditable(pages, rice, false);
    const before = await pages.lines();
    await pages.mainButton.tap();

    await pages.expectNews(before, RISES_DONE);
    await expect(pages.checkbox(oil)).toHaveCount(0);
    await expectEditable(pages, rice, true);
    expect(await desk.api.entriesAbout(oil)).toHaveLength(1);
    const [first, second, ...more] = pageLine.sent;
    expect(more).toEqual([]);
    expect(second, 'the same review').toEqual(first);
    desk.rememberReview(open);
    await desk.check('two are reviewed');
  });
}

test('two quick taps review it once', async ({ page, pageLine, desk }) => {
  const { oil } = await threeDearer(desk);
  const pages = await choose(page, desk, OLGA, oil);
  const box = await pages.mainButton.boundingBox();
  if (!box) throw new Error('The button is on the screen');
  const release = pageLine.hold();
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  release();
  await expect(pages.checkbox(oil)).toHaveCount(0);
  await sleep(SECOND_ANSWER_MS);
  expect(await desk.api.entriesAbout(oil)).toHaveLength(1);
  for (const sent of pageLine.sent) expect(sent, 'if there is a second one, it is the same').toEqual(pageLine.sent[0]);
});

test('somebody else was faster with one of two: told in words, the list is fresh, and the other one stays chosen', async ({ page, pageLine, desk, stock }) => {
  const { oil, salt, rice } = await threeDearer(desk);
  const pages = await choose(page, desk, OLGA, oil, salt);
  // The page must not notice it before the button is pressed.
  const release = pageLine.holdQuestions('/api/to-deal-with');
  await desk.review([oil], await stock.user(ANNA));
  const before = await pages.lines();
  await pages.mainButton.tap();
  await expect.poll(() => pageLine.sent.length).toBe(1);
  release();

  await pages.expectNews(before, CHANGED_MEANWHILE);
  await pages.expectNoText(/[a-z]+_[a-z]+/);
  await expect(pages.checkbox(oil), 'the list is fresh').toHaveCount(0, { timeout: PAGE_UPDATE_TIMEOUT_MS });
  await expect(pages.checkbox(salt)).toBeChecked();
  await expect(pages.checkbox(rice)).not.toBeChecked();
  await pages.expectChoice(1, '205.00');
  await desk.check('nothing else was recorded');

  const ofSalt = await seen(desk, salt);
  await pages.mainButton.tap();
  await expect(pages.checkbox(salt)).toHaveCount(0);
  desk.rememberReview(ofSalt);
  await desk.check('now the salt too');
});

test('it has become dearer still while somebody was choosing: nobody can review a price that they have not seen', async ({ page, pageLine, desk }) => {
  const { oil, salt } = await threeDearer(desk);
  const ofSalt = await seen(desk, salt);
  const pages = await choose(page, desk, OLGA, oil, salt);
  await desk.shop.receive([[oil, '10', '150']], 10);
  await pages.waitForBlock([new RegExp(oil.name), shownNewPrice('100', '150', 'l'), SEE_AGAIN], LONG_LIST_UPDATE_TIMEOUT_MS);
  await expect(pages.checkbox(oil)).not.toBeChecked();
  await expect(pages.checkbox(salt)).toBeChecked();
  await pages.mainButton.tap();
  await expect(pages.checkbox(salt)).toHaveCount(0);
  expect(pageLine.sent[0]?.body['priceRises']).toEqual([expect.objectContaining({ stockItemId: salt.id })]);
  desk.rememberReview(ofSalt);
  await desk.check('only the salt was reviewed');
});

/** Of 100, 120 and the receipts between them, so that the last receipt and its price stay what they were. */
const CHANGES_OF_THE_SUM: readonly { readonly what: string; readonly change: (desk: Desk, oil: StockItem, first: string) => Promise<unknown>; readonly earlier: string; readonly extraCost: string }[] = [
  { what: 'a receipt from in between is recorded late', change: ({ shop }, oil) => shop.receive([[oil, '100', '900']], 90), earlier: '100', extraCost: '80200' },
  { what: 'the price before the rise is corrected', change: ({ shop }, _oil, first) => shop.correct('goods_receipt', first, { 1: '50' }), earlier: '50', extraCost: '700' },
];

/** The oil has become dearer by 200 roubles in all, the salt by 205. */
async function oilAndSalt(desk: Desk): Promise<{ readonly oil: StockItem; readonly salt: StockItem; readonly first: string }> {
  const { shop } = desk;
  const oil = await shop.goods('l');
  const first = await shop.receive([[oil, '10', '100']], 120);
  await shop.receive([[oil, '10', '120']], 60);
  return { oil, first, salt: await desk.item(['100', '120.5']) };
}

for (const { what, change, earlier, extraCost } of CHANGES_OF_THE_SUM) {
  test(`${what} while somebody was choosing: the choice is taken off, and nobody signs a sum that they have not seen`, async ({ page, pageLine, desk }) => {
    const { oil, salt, first } = await oilAndSalt(desk);
    const ofSalt = await seen(desk, salt);
    const pages = await choose(page, desk, OLGA, oil, salt);
    await pages.expectChoice(2, '405.00');
    await change(desk, oil, first);
    await pages.waitForBlock([new RegExp(oil.name), shownNewPrice(earlier, '120', 'l'), shownFound(extraCost), SEE_AGAIN], LONG_LIST_UPDATE_TIMEOUT_MS);
    await expect(pages.checkbox(oil)).not.toBeChecked();
    await expect(pages.checkbox(salt)).toBeChecked();
    await pages.expectChoice(1, '205.00');
    await pages.mainButton.tap();
    await expect(pages.checkbox(salt)).toHaveCount(0);
    expect(pageLine.sent.map(({ body }) => body['priceRises'])).toEqual([riseReviewOf(ofSalt).priceRises]);
    desk.rememberReview(ofSalt);
    await desk.check('only the salt was reviewed');
    expect(await desk.api.entriesAbout(oil)).toEqual([]);
  });

  test(`${what}, and the page does not know it yet: the server refuses the old sum`, async ({ page, pageLine, desk }) => {
    const { oil, first } = await oilAndSalt(desk);
    const before = await desk.shownRise(oil);
    const pages = await choose(page, desk, OLGA, oil);
    const release = pageLine.holdQuestions('/api/to-deal-with');
    await change(desk, oil, first);
    const lines = await pages.lines();
    await pages.mainButton.tap();
    await expect.poll(() => pageLine.sent.length).toBe(1);
    expect(pageLine.sent[0]?.body['priceRises'], 'what the person has seen').toEqual(riseReviewOf([before]).priceRises);
    release();

    await pages.expectNews(lines, CHANGED_MEANWHILE);
    await pages.waitForBlock([new RegExp(oil.name), shownFound(extraCost), SEE_AGAIN], PAGE_UPDATE_TIMEOUT_MS);
    await expect(pages.checkbox(oil)).not.toBeChecked();
    await desk.check('nothing was reviewed');
    expect(await desk.api.entriesAbout(oil)).toEqual([]);

    // Whoever has seen it now may mark it.
    const now = await desk.shownRise(oil);
    await pages.checkbox(oil).check();
    await pages.mainButton.tap();
    await expect(pages.checkbox(oil)).toHaveCount(0);
    desk.rememberReview([now]);
    expect((await desk.api.entriesAbout(oil)).map(({ lines }) => lines), 'the journal keeps the sum that was seen').toMatchObject([[{ extraCost: now.extraCost }]]);
  });
}

test('what was just reviewed is not in the list any more, although the server has not answered the next question', async ({ page, pageLine, desk }) => {
  const { oil, salt, rice } = await threeDearer(desk);
  const open = await seen(desk, oil, salt);
  const pages = await choose(page, desk, OLGA, oil, salt);
  const release = pageLine.holdQuestions('/api/to-deal-with');
  await pages.mainButton.tap();
  await pages.expectText(RISES_DONE);
  for (const item of [oil, salt]) await expect(pages.checkbox(item), 'nobody can mark it once more').toHaveCount(0, { timeout: AT_ONCE_MS });
  await expect(pages.checkbox(rice)).toBeVisible();
  release();
  desk.rememberReview(open);
  await desk.check('two are reviewed');
});

/** As the page kept its drafts before it asked for the money: the new fields are not there. */
async function forgetNewFields(page: Page): Promise<number> {
  return page.evaluate(() => {
    let forgotten = 0;
    const without = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(without);
      if (typeof value !== 'object' || value === null) return value;
      return Object.fromEntries(Object.entries(value).filter(([name]) => {
        const isNew = name === 'extraCost' || name === 'earlierPrice';
        forgotten += Number(isNew);
        return !isNew;
      }).map(([name, one]) => [name, without(one)]));
    };
    for (const key of Object.keys(sessionStorage)) sessionStorage.setItem(key, JSON.stringify(without(JSON.parse(sessionStorage.getItem(key) ?? 'null'))));
    return forgotten;
  });
}

test('a choice that the page has kept from before the money was asked for: the page works, and what is sent has the money', async ({ page, pageLine, desk }) => {
  const { oil } = await threeDearer(desk);
  const open = await seen(desk, oil);
  const pages = await choose(page, desk, OLGA, oil);
  expect(await forgetNewFields(page), 'the page keeps what the person has seen').toBeGreaterThan(0);
  await pages.openRises();
  await pages.checkbox(oil).check();
  await pages.choose(WHO_REVIEWED, OLGA);
  await pages.mainButton.tap();
  await expect(pages.checkbox(oil)).toHaveCount(0);
  expect(pageLine.sent.map(({ body }) => body['priceRises'])).toEqual([riseReviewOf(open).priceRises]);
  desk.rememberReview(open);
  await desk.check('the oil is reviewed');
});

test('a review of unknown fate from before the money was asked for is not lost: it can be repeated, and counts once', async ({ page, pageLine, desk }) => {
  const { oil } = await threeDearer(desk);
  const open = await seen(desk, oil);
  const pages = await choose(page, desk, OLGA, oil);
  pageLine.breakFor('documents', 'answer lost');
  await pages.mainButton.tap();
  await expect(pages.mainButton).toHaveText(/повтор/i, { timeout: SILENT_SERVER_TIMEOUT_MS });
  await forgetNewFields(page);
  pageLine.repair();
  await pages.openRises();
  await expect(pages.mainButton).toHaveText(/повтор/i);
  await pages.mainButton.tap();
  await pages.expectText(RISES_DONE);
  expect(pageLine.sent[1]?.body['id'], 'the same review').toBe(pageLine.sent[0]?.body['id']);
  expect(await desk.api.entriesAbout(oil)).toHaveLength(1);
  desk.rememberReview(open);
  await desk.check('once');
});

test('an id that is taken by another review: told in words, and it can go under a new one', async ({ page, pageLine, desk, stock }) => {
  const { oil, salt } = await threeDearer(desk);
  const pages = await choose(page, desk, OLGA, oil);
  pageLine.breakFor('documents', 'server silent');
  await pages.mainButton.tap();
  await expect(pages.mainButton).toHaveText(/повтор/i, { timeout: SILENT_SERVER_TIMEOUT_MS });
  const id = String(pageLine.sent[0]?.body['id']);
  const [ofOil, ofSalt] = [await seen(desk, oil), await seen(desk, salt)];
  expect((await desk.api.send(riseReviewOf(ofSalt, id), await stock.user(ANNA))).status).toBe(201);
  desk.rememberReview(ofSalt);
  pageLine.repair();

  await pages.mainButton.tap();
  await pages.expectText(/уже/i);
  await pages.expectNoText(/[a-z]+_[a-z]+/);
  await expect(pages.checkbox(oil)).toBeChecked();
  await pages.action(/как нов|новый номер|нов(ая|ый|ое|ую) (запис|отмет|разбор)|ещё раз/i).first().tap();
  if (await pages.checkbox(oil).isVisible()) await pages.mainButton.tap();
  await expect(pages.checkbox(oil)).toHaveCount(0);
  expect(pageLine.sent.at(-1)?.body['id']).not.toBe(id);
  desk.rememberReview(ofOil);
  await desk.check('both, each in its own review');
});
