import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

import type { Page } from '@playwright/test';

import { ArrivalPages, ANY_COUNT, COUNTED, MOSCOW, NOT_MORE, shownMoment, together, typed, wholeMinute } from '../../support/arrival-pages.js';
import { databaseClock } from '../../support/database.js';
import { named } from '../../support/kitchen-pages.js';
import { PHONE_WIDTH } from '../../support/readability.js';
import type { Shop } from '../../support/sales-system.js';
import { expect, test } from '../../support/shortages-system.js';
import { type DocumentBody, documentLine, documentOf, type StockItem } from '../../support/stock-api.js';
import { shownQuantity, WAREHOUSE, WHO } from '../../support/stock-pages.js';
import { ANNA, PETR } from '../../support/stock-system.js';

/** What the form remembers: a repeat says the same moment, and the next receipt knows nothing of it. */
test.describe.configure({ mode: 'default', timeout: 60_000 });
test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true, timezoneId: MOSCOW });

/** In minutes ago. */
const [OPENED, CAME, COUNTED_AT] = [600, 480, 300];
const MINUTE_MS = 60_000;
const UNKNOWN = /повтор/i;
/** Longer than the server needs for a second document, if the page has sent one. */
const SECOND_ANSWER_MS = 1_000;

/** The example of the ticket, ready to be sent: it came in the morning and was counted since. */
async function filled(shop: Shop, page: Page): Promise<{ readonly pages: ArrivalPages; readonly chicken: StockItem }> {
  const chicken = await shop.goods();
  await shop.open([[chicken, '4', '350']], OPENED);
  await shop.count([[chicken, '13.5']], COUNTED_AT);
  const pages = new ArrivalPages(page, shop.trade.stock.system.webUrl);
  await pages.open('stock/receipt');
  await pages.fillReceipt(ANNA, shop.warehouse, { item: chicken, quantity: '9,5', price: '360' });
  await pages.cameAt(typed(shop.iso(CAME)));
  return { pages, chicken };
}

test('the answer is lost and the page is loaded again: the same moment is sent once more, and only that is possible', async ({ page, pageLine, shop, stock }) => {
  const { pages, chicken } = await filled(shop, page);
  pageLine.breakFor('documents', 'answer lost');
  await pages.mainButton.tap();
  await pages.expectText(UNKNOWN);
  await pages.open('stock/receipt');
  await expect.poll(() => pages.isWhenOpen(), 'nobody can change the choice').toBe(false);
  expect(await pages.chosenWhen()).toBe('earlier');
  expect(await pages.moment()).toBe(typed(shop.iso(CAME)));
  await expect(pages.momentFields.first()).not.toBeEditable();
  shop.remember(pageLine.sent[0]?.body as unknown as DocumentBody, 'goods_receipt');
  // Counted once more meanwhile: the first answer stays the answer.
  await shop.count([[chicken, '13']], 10);

  pageLine.repair();
  await pages.mainButton.tap();

  await pages.expectText(together(/привезли/i, shownMoment(shop.iso(CAME))));
  await pages.waitForBlock([named(chicken), COUNTED, shownMoment(shop.iso(COUNTED_AT)), NOT_MORE]);
  const [first, second, ...more] = pageLine.sent;
  expect(more).toEqual([]);
  expect(second, 'word for word').toEqual(first);
  expect(first?.body).toMatchObject({ happenedAt: wholeMinute(shop.iso(CAME)) });
  expect(await stock.onlyRow(shop.warehouse)).toMatchObject({ quantity: '13' });
});

test('two quick taps record it once', async ({ page, pageLine, shop, stock }) => {
  const { pages } = await filled(shop, page);
  await pages.mainButton.scrollIntoViewIfNeeded();
  const box = await pages.mainButton.boundingBox();
  if (!box) throw new Error('The button is on the screen');
  const release = pageLine.hold();
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  release();

  await pages.expectText(NOT_MORE);
  await sleep(SECOND_ANSWER_MS);
  for (const sent of pageLine.sent) expect(sent, 'if there is a second one, it is the same').toEqual(pageLine.sent[0]);
  expect((await stock.api.auditLog()).filter(({ action, warehouseName }) => action === 'goods_receipt_recorded' && warehouseName === shop.warehouse.name)).toHaveLength(1);
});

test('a draft keeps the choice and the moment over another page and a reload, and «Раньше» without a moment too', async ({ page, pageLine, shop }) => {
  const { pages } = await filled(shop, page);
  await pages.goTo('journal');
  await page.goBack();
  expect(await pages.chosenWhen()).toBe('earlier');
  expect(await pages.moment()).toBe(typed(shop.iso(CAME)));
  await pages.open('stock/receipt');
  expect(await pages.chosenWhen()).toBe('earlier');
  expect(await pages.moment()).toBe(typed(shop.iso(CAME)));
  await expect(pages.quantity()).toHaveValue('9,5');

  await pages.chooseWhen('now');
  await pages.open('stock/receipt');
  expect(await pages.chosenWhen(), 'the choice of now is kept as well').toBe('now');
  await pages.chooseWhen('earlier');
  await pages.typeMoment(typed(shop.iso(CAME - 30)));
  await pages.open('stock/receipt');
  await pages.mainButton.tap();
  await pages.expectText(NOT_MORE);
  expect(pageLine.sent.map(({ body }) => body['happenedAt'])).toEqual([wholeMinute(shop.iso(CAME - 30))]);
});

test('the next receipt begins with «Сейчас» and is one of now', async ({ page, pageLine, shop, stock }) => {
  const { pages, chicken } = await filled(shop, page);
  await pages.mainButton.tap();
  await pages.expectText(NOT_MORE);
  await pages.startNext();

  expect(await pages.chosenWhen()).toBe('now');
  await expect(pages.momentFields).toHaveCount(0);
  await pages.chooseItem(chicken);
  // The count is a new danger for this receipt.
  await pages.expectText(ANY_COUNT);
  await pages.quantity().fill('1');
  await pages.price().fill('360');
  await pages.mainButton.tap();

  await expect.poll(() => stock.onlyRow(shop.warehouse)).toMatchObject({ quantity: '14.5' });
  expect(Math.abs(Date.parse(String(pageLine.sent[1]?.body['happenedAt'])) - databaseClock(stock.container))).toBeLessThan(MINUTE_MS);
});

test('after a refusal the emptied form begins with «Сейчас» too', async ({ page, pageLine, shop }) => {
  const { pages } = await filled(shop, page);
  pageLine.refuseWith(404, { error: 'not_found' });
  await pages.mainButton.tap();
  const clear = pages.action(/очистить/i).first();
  await expect(clear).toBeVisible();
  expect(await pages.moment(), 'the refusal takes nothing away').toBe(typed(shop.iso(CAME)));

  await clear.tap();

  await expect(pages.quantity()).toHaveValue('');
  expect(await pages.chosenWhen()).toBe('now');
  await pages.open('stock/receipt');
  expect(await pages.chosenWhen()).toBe('now');
});

test.describe('a draft from before this ticket', () => {
  const KEY = 'rms:draft:goods_receipt';

  /** Only once: what the page writes afterwards has to survive a reload. */
  async function leaveDraft(page: Page, draft: object): Promise<void> {
    await page.addInitScript(
      ([key, value]) => {
        const mark = 'scenario:draft-is-left';
        if (sessionStorage.getItem(mark) !== null) return;
        sessionStorage.setItem(mark, 'yes');
        sessionStorage.setItem(key, value);
      },
      [KEY, JSON.stringify(draft)] as const,
    );
  }

  test('it opens with everything that was typed and with «Сейчас», and can be recorded', async ({ page, pageLine, shop, stock }) => {
    const [chicken, { id: userId }] = [await shop.goods(), await stock.user(PETR)];
    const entered = { userId, warehouseId: shop.warehouse.id, purchaseOrderId: '', lines: [{ key: 'line-1', stockItemId: chicken.id, quantity: '9,5', price: '360' }] };
    await leaveDraft(page, { id: randomUUID(), entered });
    const pages = new ArrivalPages(page, stock.system.webUrl);
    await pages.open('stock/receipt');

    expect(await pages.chosenWhen()).toBe('now');
    expect(await pages.chosen(WHO)).toContain(PETR);
    expect(await pages.chosen(WAREHOUSE)).toContain(shop.warehouse.name);
    await expect(pages.quantity()).toHaveValue('9,5');
    await pages.mainButton.tap();

    await expect.poll(() => stock.onlyRow(shop.warehouse)).toMatchObject({ quantity: '9.5', cost: '3420' });
    expect(Math.abs(Date.parse(String(pageLine.sent[0]?.body['happenedAt'])) - databaseClock(stock.container))).toBeLessThan(MINUTE_MS);
  });

  test('sent then and never answered: it is repeated word for word', async ({ page, pageLine, shop, stock }) => {
    const [chicken, user] = [await shop.goods(), await stock.user(PETR)];
    const body = documentOf(shop.warehouse, [documentLine(chicken, '9.5', '360')], { happenedAt: shop.iso(50) });
    await stock.record('goods_receipt', body, user);
    const entered = { userId: user.id, warehouseId: shop.warehouse.id, lines: [{ key: 'line-1', stockItemId: chicken.id, quantity: '9,5', price: '360' }] };
    await leaveDraft(page, { id: body.id, entered, sent: { userId: user.id, body } });
    const pages = new ArrivalPages(page, stock.system.webUrl);
    await pages.open('stock/receipt');
    await expect.poll(() => pages.isWhenOpen()).toBe(false);

    await pages.mainButton.tap();

    await pages.expectText(shownQuantity('9.5'));
    await expect(pages.quantity()).toHaveCount(0);
    expect(pageLine.sent).toEqual([{ path: '/api/goods-receipts', userId: user.id, body }]);
    expect(await stock.onlyRow(shop.warehouse)).toMatchObject({ quantity: '9.5' });
  });
});

test('an opening balance is always one of now: nobody asks when it came, and nobody warns', async ({ page, pageLine, shop, stock }) => {
  const chicken = await shop.goods();
  const pages = new ArrivalPages(page, stock.system.webUrl);
  await pages.open('stock/opening');
  await pages.fillReceipt(ANNA, shop.warehouse, { item: chicken, quantity: '4', price: '350' });

  await expect(pages.question).toHaveCount(0);
  await expect(pages.momentFields).toHaveCount(0);
  await pages.expectNoText(/раньше|привезли/i);
  await pages.mainButton.tap();

  await expect.poll(() => stock.onlyRow(shop.warehouse)).toMatchObject({ quantity: '4' });
  expect(Math.abs(Date.parse(String(pageLine.sent[0]?.body['happenedAt'])) - databaseClock(stock.container))).toBeLessThan(MINUTE_MS);
});
