import { setTimeout as sleep } from 'node:timers/promises';

import type { Page } from '@playwright/test';

import { shownFound } from '../../support/count-pages.js';
import { PHONE_WIDTH } from '../../support/readability.js';
import { ALL_REVIEWED, CHANGED_MEANWHILE, DONE, LONG_LIST_UPDATE_TIMEOUT_MS, LOOK_AGAIN, ShortagesPages, shownChosen, shownMissing, shownReviewedBefore, WHO_REVIEWED } from '../../support/shortages-pages.js';
import { reviewOf } from '../../support/shortages-api.js';
import { expect, hours, Shelf, test } from '../../support/shortages-system.js';
import { PAGE_UPDATE_TIMEOUT_MS } from '../../support/status-page.js';
import type { StockItem } from '../../support/stock-api.js';
import { ANNA, OLGA } from '../../support/stock-system.js';

/** The mark promises what all forms promise: once, whatever happens to the answer. The list on the page is that of the running system. */
test.describe.configure({ mode: 'default', timeout: 90_000 });
test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true, timezoneId: 'Europe/Moscow' });

const SECOND_ANSWER_MS = 1_000;
const SILENT_SERVER_TIMEOUT_MS = 20_000;

interface ThreeMissing {
  readonly oil: StockItem;
  readonly salt: StockItem;
  readonly rice: StockItem;
}

/** 1 litre for 100, 2 kg for 20.50 and 3 kg for 150. */
async function threeMissing(shelf: Shelf): Promise<ThreeMissing> {
  const { shop } = shelf;
  const [oil, salt, rice] = [await shop.goods('l'), await shop.goods(), await shop.goods()];
  await shop.open([[oil, '10', '100'], [salt, '10', '10.25'], [rice, '10', '50']], hours(30));
  await shelf.count([[oil, '9'], [salt, '8'], [rice, '7']], hours(5));
  return { oil, salt, rice };
}

async function choose(page: Page, shelf: Shelf, person: string, ...items: readonly StockItem[]): Promise<ShortagesPages> {
  const pages = new ShortagesPages(page, shelf.shop.trade.stock.system.webUrl);
  await pages.openShortages();
  await pages.choose(WHO_REVIEWED, person);
  for (const item of items) await pages.checkbox(item).check();
  return pages;
}

/** Whether a person can choose something else: another person or another shortage. */
async function expectEditable(pages: ShortagesPages, item: StockItem, isEditable: boolean): Promise<void> {
  await expect.poll(() => pages.isChoiceOpen(WHO_REVIEWED), { timeout: SILENT_SERVER_TIMEOUT_MS }).toBe(isEditable);
  const checkbox = pages.checkbox(item);
  await expect.poll(async () => (await checkbox.count()) > 0 && (await checkbox.isEnabled())).toBe(isEditable);
}

test('two of three are reviewed: said so, they are gone, the third one stays, and nothing is chosen any more', async ({ page, pageLine, shelf }) => {
  const { oil, salt, rice } = await threeMissing(shelf);
  const open = [shelf.openOf(oil), shelf.openOf(salt)];
  const pages = await choose(page, shelf, OLGA, oil, salt);
  await pages.expectText(shownChosen(2, '120.50'));
  const before = await pages.lines();
  await pages.mainButton.tap();

  await pages.expectNews(before, DONE);
  await expect(pages.checkbox(oil)).toHaveCount(0);
  await expect(pages.checkbox(salt)).toHaveCount(0);
  await expect(pages.checkbox(rice)).toBeVisible();
  await expect(pages.checkbox(rice)).not.toBeChecked();
  await pages.expectNoText(/выбрано[^\d]{0,5}[1-9]/i);
  shelf.rememberReview(open, OLGA);
  await shelf.check('the rice is still open');
  expect(pageLine.sent).toHaveLength(1);
  expect(pageLine.sent[0]).toMatchObject({ path: '/api/shortage-reviews' });
  const [first] = pageLine.sent;
  expect(first?.body['shortages']).toHaveLength(2);
  expect(first?.body['shortages']).toEqual(expect.arrayContaining([...reviewOf(open).shortages]));
  expect((await shelf.api.entriesAbout(oil)).map(({ userName }) => userName)).toEqual([OLGA]);

  await test.step('and the list goes on: the next one can be reviewed at once', async () => {
    await pages.checkbox(rice).check();
    if (!(await pages.chosen(WHO_REVIEWED)).includes(OLGA)) await pages.choose(WHO_REVIEWED, OLGA);
    await pages.mainButton.tap();
    await expect(pages.checkbox(rice)).toHaveCount(0);
    shelf.rememberReview([shelf.openOf(rice)], OLGA);
    await shelf.expectNothing('all three');
    expect(pageLine.sent[1]?.body['id'], 'another review').not.toBe(first?.body['id']);
  });
});

test('the page sends the exact quantity of the server and not the one that it shows', async ({ page, pageLine, shelf, trade }) => {
  const { shop } = shelf;
  const [oil, sauce] = [await shop.goods('l'), await shop.preparation()];
  await shop.open([[oil, '10', '100']], 300);
  const recipe = await trade.kitchen.recipe(sauce, '7', [{ stockItemId: oil.id, quantity: '1' }]);
  await shop.cook(recipe, '3', 200);
  await shelf.count([[oil, '9.5']], 60);
  const pages = await choose(page, shelf, ANNA, oil);
  await pages.waitForBlock([new RegExp(oil.name), shownMissing('0.071', 'l')]);
  await pages.mainButton.tap();
  await expect(pages.checkbox(oil)).toHaveCount(0);
  expect(pageLine.sent[0]?.body).toMatchObject({ shortages: [{ quantity: '0.0714285715' }] });
  shelf.rememberReview([shelf.openOf(oil)], ANNA);
  await shelf.expectNothing('reviewed');
});

for (const trouble of ['answer lost', 'server silent', 'server hangs', 'proxy answers', 'database down'] as const) {
  test(`${trouble}: the review can be repeated but not changed, also after loading the page again, and counts once`, async ({ page, pageLine, shelf }) => {
    const { oil, salt, rice } = await threeMissing(shelf);
    const pages = await choose(page, shelf, OLGA, oil, salt);
    pageLine.breakFor('documents', trouble);
    await pages.mainButton.tap();
    await expect(pages.mainButton).toHaveText(/повтор/i, { timeout: SILENT_SERVER_TIMEOUT_MS });
    await expectEditable(pages, rice, false);
    await pages.expectText(/неизвестно|не ответил|нет ответа|не отвечает|недоступн/i);
    expect(await shelf.api.entriesAbout(oil)).toHaveLength(trouble === 'answer lost' ? 1 : 0);
    pageLine.repair();

    await pages.openShortages();
    await expect(pages.mainButton).toHaveText(/повтор/i);
    await expectEditable(pages, rice, false);
    const before = await pages.lines();
    await pages.mainButton.tap();

    await pages.expectNews(before, DONE);
    await expect(pages.checkbox(oil)).toHaveCount(0);
    await expect(pages.checkbox(salt)).toHaveCount(0);
    await expectEditable(pages, rice, true);
    expect(await shelf.api.entriesAbout(oil)).toHaveLength(1);
    const [first, second, ...more] = pageLine.sent;
    expect(more).toEqual([]);
    expect(second, 'the same review').toEqual(first);
    shelf.rememberReview([shelf.openOf(oil), shelf.openOf(salt)], OLGA);
    await shelf.check('two are reviewed');
  });
}

test('two quick taps review it once', async ({ page, pageLine, shelf }) => {
  const { oil } = await threeMissing(shelf);
  const pages = await choose(page, shelf, OLGA, oil);
  const box = await pages.mainButton.boundingBox();
  if (!box) throw new Error('The button is on the screen');
  const release = pageLine.hold();
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  release();
  await expect(pages.checkbox(oil)).toHaveCount(0);
  await sleep(SECOND_ANSWER_MS);
  expect(await shelf.api.entriesAbout(oil)).toHaveLength(1);
  for (const sent of pageLine.sent) expect(sent, 'if there is a second one, it is the same').toEqual(pageLine.sent[0]);
});

test('somebody else was faster with one of two: told in words, the list is fresh, and the other one stays chosen', async ({ page, pageLine, shelf, stock }) => {
  const { oil, salt, rice } = await threeMissing(shelf);
  const pages = await choose(page, shelf, OLGA, oil, salt);
  // The page must not notice it before the button is pressed.
  const release = pageLine.holdQuestions('/api/shortages');
  await shelf.review([oil], await stock.user(ANNA));
  const before = await pages.lines();
  await pages.mainButton.tap();
  await expect.poll(() => pageLine.sent.length).toBe(1);
  release();

  await pages.expectNews(before, CHANGED_MEANWHILE);
  await pages.expectNoText(/[a-z]+_[a-z]+/);
  await expect(pages.checkbox(oil), 'the list is fresh').toHaveCount(0, { timeout: PAGE_UPDATE_TIMEOUT_MS });
  await expect(pages.checkbox(salt)).toBeChecked();
  await expect(pages.checkbox(rice)).not.toBeChecked();
  await pages.expectText(shownChosen(1, '20.50'));
  await shelf.check('nothing else was recorded');
  expect(await shelf.api.entriesAbout(salt)).toHaveLength(0);

  const open = shelf.openOf(salt);
  await pages.mainButton.tap();
  await expect(pages.checkbox(salt)).toHaveCount(0);
  shelf.rememberReview([open], OLGA);
  await shelf.check('now the salt too');
});

test('a delivery that came late has made it larger: the page shows both quantities, and only what is seen is reviewed', async ({ page, pageLine, shelf }) => {
  const { oil, salt } = await threeMissing(shelf);
  const pages = await choose(page, shelf, OLGA, oil, salt);
  const release = pageLine.holdQuestions('/api/shortages');
  await shelf.shop.receive([[oil, '1.5', '100']], hours(20));
  const before = await pages.lines();
  await pages.mainButton.tap();
  await expect.poll(() => pageLine.sent.length).toBe(1);
  release();
  await pages.expectNews(before, CHANGED_MEANWHILE);
  await pages.waitForBlock([new RegExp(oil.name), shownMissing('2.5', 'l'), shownFound('250'), LOOK_AGAIN], PAGE_UPDATE_TIMEOUT_MS);
  await expect(pages.checkbox(oil), 'nobody has seen this quantity when they chose').not.toBeChecked();
  await expect(pages.checkbox(salt), 'what has not changed stays chosen').toBeChecked();
  await pages.expectText(shownChosen(1, '20.50'));
  await shelf.check('nothing was reviewed');

  await pages.checkbox(salt).uncheck();
  await pages.checkbox(oil).check();
  await pages.expectText(shownChosen(1, '250.00'));
  await pages.mainButton.tap();
  await expect(pages.checkbox(oil)).toHaveCount(0);
  shelf.rememberReview([shelf.openOf(oil)], OLGA);
  await shelf.check('two and a half');

  await test.step('and open again on the open page as soon as it grows', async () => {
    await shelf.shop.receive([[oil, '1', '100']], hours(19));
    const again = await pages.waitForBlock([new RegExp(oil.name), shownMissing('3.5', 'l'), shownReviewedBefore('2.5', 'l')], LONG_LIST_UPDATE_TIMEOUT_MS);
    expect(again.text).toMatch(shownFound('350'));
    await expect(pages.checkbox(oil), 'nobody has chosen this one').not.toBeChecked();
  });
});

test('it has grown before the button is pressed: not chosen any more, so one tap cannot review what nobody has seen', async ({ page, pageLine, shelf }) => {
  const { oil, salt } = await threeMissing(shelf);
  const pages = await choose(page, shelf, OLGA, oil, salt);
  await shelf.shop.receive([[oil, '40', '100']], hours(20));
  await pages.waitForBlock([new RegExp(oil.name), shownMissing('41', 'l'), LOOK_AGAIN], LONG_LIST_UPDATE_TIMEOUT_MS);
  await expect(pages.checkbox(oil)).not.toBeChecked();
  await expect(pages.checkbox(salt)).toBeChecked();
  await pages.mainButton.tap();
  await expect(pages.checkbox(salt)).toHaveCount(0);
  expect(pageLine.sent[0]?.body['shortages']).toEqual([expect.objectContaining({ stockItemId: salt.id })]);
  shelf.rememberReview([shelf.openOf(salt)], OLGA);
  await shelf.check('only the salt was reviewed');
});

test('the sum of what is chosen follows a corrected price', async ({ page, shelf }) => {
  const { shop } = shelf;
  const oil = await shop.goods('l');
  await shop.open([[oil, '0', '100']], hours(30));
  const delivery = await shop.receive([[oil, '10', '100']], hours(20));
  await shelf.count([[oil, '8']], hours(5));
  const pages = await choose(page, shelf, OLGA, oil);
  await pages.expectText(shownChosen(1, '200.00'));
  await shop.correct('goods_receipt', delivery, { 1: '130' });
  await pages.expectText(shownChosen(1, '260.00'), LONG_LIST_UPDATE_TIMEOUT_MS);
  await pages.expectChosen(oil);
  await pages.mainButton.tap();
  await expect(pages.checkbox(oil)).toHaveCount(0);
  shelf.rememberReview([shelf.openOf(oil)], OLGA);
  await shelf.expectNothing('the quantity was the same');
});

test('an id that is taken by another review: told in words, and it can go under a new one', async ({ page, pageLine, shelf, stock }) => {
  const { oil, salt } = await threeMissing(shelf);
  const pages = await choose(page, shelf, OLGA, oil);
  pageLine.breakFor('documents', 'server silent');
  await pages.mainButton.tap();
  await expect(pages.mainButton).toHaveText(/повтор/i, { timeout: SILENT_SERVER_TIMEOUT_MS });
  const id = String(pageLine.sent[0]?.body['id']);
  const ofSalt = shelf.openOf(salt);
  expect((await shelf.api.send(reviewOf([ofSalt], id), await stock.user(ANNA))).status).toBe(201);
  shelf.rememberReview([ofSalt], ANNA);
  pageLine.repair();

  await pages.mainButton.tap();
  await pages.expectText(/уже/i);
  await pages.expectNoText(/[a-z]+_[a-z]+/);
  await expect(pages.checkbox(oil)).toBeChecked();
  await pages.action(/как нов|новый номер|нов(ая|ый|ое|ую) (запис|отмет|разбор)|ещё раз/i).first().tap();
  if (await pages.checkbox(oil).isVisible()) await pages.mainButton.tap();
  await expect(pages.checkbox(oil)).toHaveCount(0);
  expect(pageLine.sent.at(-1)?.body['id']).not.toBe(id);
  shelf.rememberReview([shelf.openOf(oil)], OLGA);
  await shelf.check('both, each in its own review');
  await pages.expectNoText(ALL_REVIEWED);
});
