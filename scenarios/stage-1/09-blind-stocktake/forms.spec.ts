import { setTimeout as sleep } from 'node:timers/promises';

import type { Page } from '@playwright/test';

import { DATABASE_DOWN, SERVER_SILENT } from '../../support/app-page.js';
import { CLEAR, CountPages, SHORTAGE, shownShortage } from '../../support/count-pages.js';
import { databaseClock } from '../../support/database.js';
import { giveOwnClock } from '../../support/phone-clock.js';
import { PHONE_WIDTH } from '../../support/readability.js';
import type { Shop } from '../../support/sales-system.js';
import { documentLine, documentOf, type StockItem } from '../../support/stock-api.js';
import { counted } from '../../support/stock-counts-api.js';
import { expect, test } from '../../support/stock-counts-system.js';
import { WAREHOUSE, WHO } from '../../support/stock-pages.js';
import { ANNA } from '../../support/stock-system.js';

/** Everything that the earlier forms promise holds for a count too: once, whatever happens to the answer. */
test.describe.configure({ mode: 'default', timeout: 90_000 });
test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true });

const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;
const SECOND_ANSWER_MS = 1_000;
/** More than a page may wait for a silent server, see ticket 01. */
const SILENT_SERVER_TIMEOUT_MS = 20_000;

interface OpenForm {
  readonly pages: CountPages;
  readonly oil: StockItem;
  readonly salt: StockItem;
}

/** The form with 9 l of oil typed, and 10 l by the books. The salt is not counted. */
async function fillForm(page: Page, shop: Shop): Promise<OpenForm> {
  const [oil, salt] = [await shop.goods('l'), await shop.goods()];
  await shop.receive([[oil, '10', '100'], [salt, '1', '20']], 100);
  const pages = new CountPages(page, shop.trade.stock.system.webUrl);
  await pages.openCount();
  await pages.begin(ANNA, shop.warehouse, oil, salt);
  await pages.field(oil).fill('9');
  return { pages, oil, salt };
}

/** Everything that belongs to the document: nothing of it can be changed, or all of it can. */
async function expectEditable({ pages, oil, salt }: OpenForm, isEditable: boolean): Promise<void> {
  for (const item of [oil, salt]) await expect.poll(() => pages.field(item).isEditable(), { timeout: SILENT_SERVER_TIMEOUT_MS }).toBe(isEditable);
  for (const name of [WHO, WAREHOUSE]) await expect.poll(() => pages.isChoiceOpen(name), `the choice ${String(name)}`).toBe(isEditable);
}

/** How many counts the journal of the warehouse has. */
async function recorded({ trade, warehouse }: Shop): Promise<number> {
  return (await trade.stock.api.auditLog()).filter(({ action, warehouseName }) => action === 'stock_count_recorded' && warehouseName === warehouse.name).length;
}

for (const trouble of ['answer lost', 'server silent', 'server hangs', 'proxy answers', 'database down'] as const) {
  test(`${trouble}: the count can be repeated but not changed, also after loading the page again, and counts once`, async ({ page, pageLine, shop }) => {
    const form = await fillForm(page, shop);
    const { pages, oil } = form;
    await expectEditable(form, true);

    pageLine.breakFor('documents', trouble);
    await pages.mainButton.tap();
    await expectEditable(form, false);
    await expect(pages.mainButton).toBeEnabled({ timeout: SILENT_SERVER_TIMEOUT_MS });
    await pages.expectText(/повтор/i);
    await pages.expectNoText(SHORTAGE);
    await expect(pages.action(CLEAR), 'nobody knows yet whether it is recorded').toHaveCount(0);
    expect(await recorded(shop)).toBe(trouble === 'answer lost' ? 1 : 0);
    pageLine.repair();
    // Meanwhile there is one more thing on the shelf. It does not belong to what was sent.
    await shop.receive([[await shop.goods(), '1', '1']], 50);
    await pages.openCount();
    await expectEditable(form, false);
    expect(await pages.chosen(WAREHOUSE), 'the warehouse of the count, whatever is chosen elsewhere').toContain(shop.warehouse.name);
    await expect(pages.field(oil)).toHaveValue('9');
    await pages.mainButton.tap();

    await pages.expectText(shownShortage('1', '100.00', 'l'));
    expect(await recorded(shop)).toBe(1);
    const [first, second, ...more] = pageLine.sent;
    expect(more).toEqual([]);
    expect(second, 'the same count, also its moment').toEqual(first);
    await pages.openCount();
    await pages.choose(WAREHOUSE, shop.warehouse.name);
    await expect(pages.field(oil), 'it is done').toHaveValue('');
    await expectEditable(form, true);
  });
}

test('two quick taps record it once', async ({ page, pageLine, shop }) => {
  const { pages } = await fillForm(page, shop);
  const box = await pages.mainButton.boundingBox();
  if (!box) throw new Error('The button is on the screen');
  const release = pageLine.hold();

  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  release();

  await pages.expectText(shownShortage('1', '100.00', 'l'));
  // Time for the answer to a second count, if the page has sent one.
  await sleep(SECOND_ANSWER_MS);
  expect(await recorded(shop)).toBe(1);
  for (const sent of pageLine.sent) expect(sent, 'if there is a second one, it is the same').toEqual(pageLine.sent[0]);
});

test('without a person nothing is sent', async ({ page, pageLine, shop }) => {
  const oil = await shop.goods('l');
  await shop.receive([[oil, '10', '100']], 100);
  const pages = new CountPages(page, shop.trade.stock.system.webUrl);
  await pages.openCount();
  await pages.choose(WAREHOUSE, shop.warehouse.name);
  await pages.field(oil).fill('9');
  const before = await pages.text();

  if (await pages.mainButton.isEnabled()) await pages.mainButton.tap();

  await expect.poll(() => pages.text(), 'the page tells what is missing').not.toBe(before);
  expect(pageLine.sent).toEqual([]);
  await expect(pages.field(oil)).toHaveValue('9');
});

test('an id that is taken by another content: told in words, and the quantities can go under a new one', async ({ page, pageLine, shop, stock }) => {
  const form = await fillForm(page, shop);
  const { pages, oil } = form;
  pageLine.breakFor('documents', 'server silent');
  await pages.mainButton.tap();
  // The form is closed already while it asks for the time.
  await expect.poll(() => pageLine.sent.length).toBe(1);
  await expectEditable(form, false);
  const id = String(pageLine.sent[0]?.body['id']);
  await stock.record('goods_receipt', documentOf(stock.newWarehouse(), [documentLine(oil, '1', '1')], { id }));
  pageLine.repair();

  await pages.mainButton.tap();
  await pages.expectText(/уже/i);
  await pages.expectNoText(/[a-z]+_[a-z]+/);
  await expect(pages.field(oil)).toHaveValue('9');
  await expect(pages.action(CLEAR).first()).toBeVisible();
  await pages.action(/как нов|новый номер|нов(ая|ый|ое|ую) (документ|инвентаризац|подсч[её]т)/i).first().tap();
  if ((await recorded(shop)) === 0 && (await pages.mainButton.isVisible())) await pages.mainButton.tap();

  await pages.expectText(shownShortage('1', '100.00', 'l'));
  expect(await recorded(shop)).toBe(1);
  expect(pageLine.sent.at(-1)?.body['id']).not.toBe(id);
});

test('after a refusal the form can be emptied: the quantities go, the person and the warehouse stay', async ({ page, pageLine, shop }) => {
  const form = await fillForm(page, shop);
  const { pages, oil } = form;
  pageLine.refuseWith(409, { error: 'no_opening_balance' });
  await pages.mainButton.tap();
  const clear = pages.action(CLEAR).first();
  await expect(clear).toBeVisible();

  await clear.tap();

  await expect(pages.field(oil)).toHaveValue('');
  expect(await pages.chosen(WHO)).toContain(ANNA);
  expect(await pages.chosen(WAREHOUSE)).toContain(shop.warehouse.name);
  await pages.openCount();
  await pages.choose(WAREHOUSE, shop.warehouse.name);
  await expect(pages.field(oil), 'the draft is really gone').toHaveValue('');
});

test('a draft is still there after a look at another page and after loading the page again', async ({ page, shop }) => {
  const { pages, oil, salt } = await fillForm(page, shop);
  await pages.goTo('journal');
  await page.goBack();
  await expect(pages.field(oil)).toHaveValue('9');
  await pages.openCount();
  await expect(pages.field(oil)).toHaveValue('9');
  await expect(pages.field(salt)).toHaveValue('');
  expect(await pages.chosen(WHO)).toContain(ANNA);
  expect(await pages.chosen(WAREHOUSE)).toContain(shop.warehouse.name);
});

test.describe('the moment of a count is the moment of sending', () => {
  for (const [what, offsetMs] of [['two hours fast', 2 * HOUR_MS], ['two hours slow', -2 * HOUR_MS]] as const) {
    test(`a phone that is ${what} records a count of now`, async ({ page, pageLine, shop, stock }) => {
      await giveOwnClock(page, offsetMs);
      const { pages } = await fillForm(page, shop);
      await pages.mainButton.tap();

      await pages.expectText(shownShortage('1', '100.00', 'l'));
      const happenedAt = Date.parse(String(pageLine.sent[0]?.body['happenedAt']));
      expect(Math.abs(happenedAt - databaseClock(stock.container))).toBeLessThan(MINUTE_MS);
    });
  }

  test('what was recorded while somebody was counting is a part of the books', async ({ page, pageLine, shop, stock }) => {
    const { pages, oil } = await fillForm(page, shop);
    const openedAt = databaseClock(stock.container);
    // A moment after the form was opened and filled in, and before it is sent.
    await stock.record('goods_receipt', documentOf(shop.warehouse, [documentLine(oil, '5', '100')], { happenedAt: new Date(openedAt).toISOString() }));

    await pages.mainButton.tap();

    await pages.expectText(shownShortage('6', '600.00', 'l'));
    expect(Date.parse(String(pageLine.sent[0]?.body['happenedAt']))).toBeGreaterThanOrEqual(openedAt);
    expect(await stock.api.stock(shop.warehouse)).toEqual(expect.arrayContaining([expect.objectContaining({ stockItemId: oil.id, quantity: '9' })]));
  });

  for (const [trouble, words] of [['server silent', SERVER_SILENT], ['database down', DATABASE_DOWN]] as const) {
    test(`${trouble} before the sending: nothing is sent, and the form stays open`, async ({ page, pageLine, shop }) => {
      const form = await fillForm(page, shop);
      const { pages, oil } = form;
      pageLine.breakFor('questions', trouble);
      await pages.mainButton.tap();
      await pages.expectText(words, SILENT_SERVER_TIMEOUT_MS);
      expect(pageLine.sent, 'nobody has told the time').toEqual([]);
      pageLine.repair();
      await expectEditable(form, true);
      await expect(pages.field(oil)).toHaveValue('9');
      await pages.field(oil).fill('8');
      await pages.mainButton.tap();

      await pages.expectText(shownShortage('2', '200.00', 'l'));
      expect(pageLine.sent.map(({ body }) => body['lines'])).toEqual([[counted(oil, '8')]]);
    });
  }
});
