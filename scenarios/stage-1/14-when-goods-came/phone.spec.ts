import type { Page } from '@playwright/test';

import { ANY_COUNT, ArrivalPages, BEFORE_AND_AFTER, BEFORE_COUNT, CHOOSE_EARLIER, COUNTED, IN_OPENING_BALANCE, MOSCOW, NOT_COUNTED_THEN, NOT_MORE, shownMoment, together, typed, wholeMinute } from '../../support/arrival-pages.js';
import { AGREES, CountPages, shownSurplus } from '../../support/count-pages.js';
import { databaseClock } from '../../support/database.js';
import { named } from '../../support/kitchen-pages.js';
import type { PageLine } from '../../support/page-line.js';
import { orderLine, orderOf } from '../../support/purchases-api.js';
import { Purchases } from '../../support/purchases-system.js';
import { PHONE_WIDTH } from '../../support/readability.js';
import type { Shop } from '../../support/sales-system.js';
import { shownMissing, ShortagesPages, shownReviewedBefore } from '../../support/shortages-pages.js';
import { expect, test } from '../../support/shortages-system.js';
import type { DocumentBody, StockItem } from '../../support/stock-api.js';
import { counted, countOf, CountsApi } from '../../support/stock-counts-api.js';
import { shownAverage, shownChange, shownQuantity, WAREHOUSE, WHO } from '../../support/stock-pages.js';
import { ANNA, PETR } from '../../support/stock-system.js';
import { PAGE_UPDATE_TIMEOUT_MS } from '../../support/status-page.js';

/** Somebody comes from the kitchen in the evening and records what was brought in the morning. Everything goes through the real server. */
test.describe.configure({ mode: 'default', timeout: 60_000 });
test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true, timezoneId: MOSCOW });

/** In minutes ago. */
const [OPENED, CAME, COUNTED_AT] = [600, 480, 300];
const MINUTE_MS = 60_000;
const RECEIPT = { quantity: '9,5', price: '360' };

function pagesOf(shop: Shop, page: Page): ArrivalPages {
  return new ArrivalPages(page, shop.trade.stock.system.webUrl);
}

/** 4 kg by the books and 13.5 kg counted. Returns the chicken and the id of the count. */
async function countedChicken(shop: Shop): Promise<{ readonly chicken: StockItem; readonly countId: string }> {
  const chicken = await shop.goods();
  await shop.open([[chicken, '4', '350']], OPENED);
  const body = countOf(shop.warehouse, [counted(chicken, '13.5')], { happenedAt: shop.iso(COUNTED_AT) });
  expect((await new CountsApi(shop.trade.stock.api).send(body, await shop.trade.stock.user())).status).toBe(201);
  shop.rememberCount(body);
  return { chicken, countId: body.id };
}

function rememberSent(shop: Shop, line: PageLine): void {
  shop.remember(line.sent[0]?.body as unknown as DocumentBody, 'goods_receipt');
}

test('the page warns, the person says when the goods came, and the stock stays as it was counted', async ({ page, pageLine, shop, stock }) => {
  const { chicken, countId } = await countedChicken(shop);
  const pages = pagesOf(shop, page);
  await pages.open('stock');
  await pages.choose(WAREHOUSE, shop.warehouse.name);
  await pages.startDocument('stock/receipt');
  await pages.fillReceipt(PETR, shop.warehouse, { item: chicken, ...RECEIPT });

  await test.step('«Сейчас» is chosen, and the page says what would happen', async () => {
    expect(await pages.chosenWhen()).toBe('now');
    await pages.waitForBlock([named(chicken), COUNTED, shownMoment(shop.iso(COUNTED_AT)), CHOOSE_EARLIER]);
    await test.info().attach('hint', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
  });

  await test.step('«Раньше» with the time of the morning', async () => {
    await pages.cameAt(typed(shop.iso(CAME)));
    await pages.expectText(/8 часов назад|вчера/i);
    await pages.waitForBlock([named(chicken), BEFORE_COUNT, shownMoment(shop.iso(COUNTED_AT))]);
    await pages.expectNoText(CHOOSE_EARLIER);
    await test.info().attach('earlier', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
    await pages.mainButton.tap();
  });

  await test.step('what has become of it', async () => {
    const row = await pages.waitForBlock([named(chicken), shownQuantity('13.5'), COUNTED, NOT_MORE]);
    expect(row.text).toMatch(together(COUNTED, shownMoment(shop.iso(COUNTED_AT))));
    expect(row.text).toMatch(shownAverage('357.04'));
    expect(row.text).toMatch(/на складе/i);
    expect(row.text).not.toMatch(BEFORE_AND_AFTER);
    expect(row.text, 'somebody may have been wrong about the count').toMatch(NOT_COUNTED_THEN);
    await pages.expectText(together(/привезли/i, shownMoment(shop.iso(CAME))));
    await test.info().attach('recorded', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
  });

  expect(pageLine.sent).toHaveLength(1);
  expect(pageLine.sent[0]?.body).toMatchObject({ happenedAt: wholeMinute(shop.iso(CAME)) });
  rememberSent(shop, pageLine);
  expect(await stock.onlyRow(shop.warehouse)).toMatchObject({ quantity: '13.5', cost: '4820' });
  await shop.check('the receipt from the phone');

  await test.step('the result of the count: nothing is too much any more', async () => {
    const result = new CountPages(page, stock.system.webUrl);
    await result.openResult(countId);
    const row = await result.waitForBlock([named(chicken), shownQuantity('13.5'), AGREES]);
    expect(row.text, 'and what it was at first').toMatch(shownSurplus('9.5', '3325'));
  });

  await test.step('the journal: when it was recorded and when the goods came', async () => {
    const entry = (await stock.api.auditLog()).find(({ documentId }) => documentId === pageLine.sent[0]?.body['id']);
    await pages.goTo('journal');
    const block = [named(shop.warehouse), new RegExp(PETR), shownQuantity('9.5')];
    const shown = await pages.waitForBlock([...block, shownMoment(shop.iso(CAME)), new RegExp(typed(String(entry?.at)).slice(11))]);
    expect(shown.text, 'only this entry').not.toMatch(new RegExp(ANNA));
  });
});

test('who leaves «Сейчас» in spite of the hint can record it: 23 kg, as before', async ({ page, pageLine, shop, stock }) => {
  const { chicken } = await countedChicken(shop);
  const pages = pagesOf(shop, page);
  await pages.open('stock/receipt');
  await pages.fillReceipt(ANNA, shop.warehouse, { item: chicken, ...RECEIPT });
  await pages.expectText(ANY_COUNT);

  await pages.mainButton.tap();

  await pages.expectText(shownChange('13.5', { quantity: '23', cost: '8145', averagePrice: '354.13' }));
  await pages.expectNoText(NOT_MORE);
  await pages.expectNoText(/привезли \d/i);
  expect(pageLine.sent).toHaveLength(1);
  expect(await stock.onlyRow(shop.warehouse)).toMatchObject({ quantity: '23', cost: '8145' });
});

test('goods for an order that came yesterday: the hints and the moment are the same as without an order', async ({ page, pageLine, shop, stock, trade }) => {
  const purchases = new Purchases(trade.kitchen);
  const [chicken, supplier] = [await shop.goods(), purchases.supplier()];
  await shop.open([[chicken, '4', '350']], 3000);
  await shop.count([[chicken, '13.5']], COUNTED_AT);
  const order = await purchases.order(orderOf(supplier, shop.warehouse, [orderLine('10', await purchases.agree(supplier, chicken, '360'))]));
  const pages = pagesOf(shop, page);
  await pages.openReceiptOf(order.id);
  await pages.waitForBlock([named(chicken), COUNTED, shownMoment(shop.iso(COUNTED_AT)), CHOOSE_EARLIER]);
  await pages.choose(WHO, ANNA);
  await pages.quantity().fill('9,5');
  await pages.price().fill('360');

  await pages.cameAt(typed(shop.iso(1500)));
  await pages.mainButton.tap();

  await pages.expectText(together(/привезли/i, shownMoment(shop.iso(1500))));
  await pages.waitForBlock([named(chicken), COUNTED, NOT_MORE]);
  expect(pageLine.sent[0]?.body).toMatchObject({ purchaseOrderId: order.id, happenedAt: wholeMinute(shop.iso(1500)) });
  expect(await purchases.api.order(order)).toMatchObject({ state: 'received', receipts: [{ happenedAt: wholeMinute(shop.iso(1500)) }] });
  expect(await stock.onlyRow(shop.warehouse)).toMatchObject({ quantity: '13.5', cost: '4820' });
});

test('an order that begins in a form without numbers begins with «Сейчас»: the moment was meant for something else', async ({ page, pageLine, shop, stock, trade }) => {
  const purchases = new Purchases(trade.kitchen);
  const [chicken, supplier] = [await shop.goods(), purchases.supplier()];
  await purchases.order(orderOf(supplier, shop.warehouse, [orderLine('10', await purchases.agree(supplier, chicken, '360'))]));
  const pages = pagesOf(shop, page);
  await pages.open('stock/receipt');
  await pages.choose(WHO, ANNA);
  await pages.cameAt(typed(shop.iso(1500)));
  await pages.goToPurchases();
  await pages.receiveOrder(supplier);

  expect(await pages.chosenWhen()).toBe('now');
  await expect(pages.shownMomentFields).toHaveCount(0);
  await pages.quantity().fill('10');
  await pages.price().fill('360');
  await pages.mainButton.tap();
  await expect.poll(() => stock.onlyRow(shop.warehouse)).toMatchObject({ quantity: '10' });
  expect(Math.abs(Date.parse(String(pageLine.sent[0]?.body['happenedAt'])) - databaseClock(stock.container))).toBeLessThan(MINUTE_MS);
});

test('a late receipt changes a shortage: the list says how much is missing now and what it was', async ({ page, pageLine, shop, shelf, stock }) => {
  const chicken = await shop.goods();
  await shop.open([[chicken, '4', '350']], OPENED);
  await shelf.count([[chicken, '3.2']], COUNTED_AT);
  await shelf.review();
  const pages = pagesOf(shop, page);
  await pages.open('stock/receipt');
  await pages.fillReceipt(ANNA, shop.warehouse, { item: chicken, quantity: '1', price: '360' });
  await pages.cameAt(typed(shop.iso(CAME)));
  await pages.mainButton.tap();

  const row = await pages.waitForBlock([named(chicken), shownQuantity('3.2'), NOT_MORE]);
  expect(row.text).not.toMatch(BEFORE_AND_AFTER);
  rememberSent(shop, pageLine);
  await shelf.check('1.8 kg are missing');
  const shortages = new ShortagesPages(page, stock.system.webUrl);
  await shortages.openShortages();
  await shortages.waitForBlock([named(chicken), shownMissing('1.8'), shownReviewedBefore('0.8')], PAGE_UPDATE_TIMEOUT_MS);
});

test('two items, and only one of them was counted since: each row says what is true for it', async ({ page, shop, stock }) => {
  const [chicken, oil] = [await shop.goods(), await shop.goods('l')];
  await shop.open([[chicken, '4', '350'], [oil, '2', '100']], OPENED);
  await shop.count([[chicken, '12']], COUNTED_AT);
  const pages = pagesOf(shop, page);
  await pages.open('stock/receipt');
  await pages.fillReceipt(ANNA, shop.warehouse, { item: chicken, ...RECEIPT }, { item: oil, quantity: '3', price: '110' });
  await pages.cameAt(typed(shop.iso(CAME)));
  await pages.mainButton.tap();

  const [meat, litres] = [await pages.waitForBlock([named(chicken), shownQuantity('12'), NOT_MORE]), await pages.waitForBlock([named(oil), shownQuantity('5', 'l')])];
  // 12 - 9.5: a number that nobody has ever counted or recorded.
  expect(meat.text).not.toMatch(shownQuantity('2.5'));
  expect(meat.text).not.toMatch(BEFORE_AND_AFTER);
  expect(litres.text).toMatch(shownChange('2', { quantity: '5', cost: '530', averagePrice: '106.00' }, 'l'));
  expect(litres.text).not.toMatch(NOT_MORE);
  await pages.expectNoText(IN_OPENING_BALANCE);
  expect(await stock.api.stock(shop.warehouse)).toHaveLength(2);
});
