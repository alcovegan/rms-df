import type { Page } from '@playwright/test';

import { dayAfter } from '../../support/kitchen-api.js';
import { named } from '../../support/kitchen-pages.js';
import { giveOwnClock } from '../../support/phone-clock.js';
import {
  AS_AGREED,
  FOREIGN_WORDS,
  NOT_COME,
  NOT_ORDERED,
  OFF_AGREEMENT,
  ORDER,
  PurchasePages,
  RECEIVED,
  shownCheaper,
  shownDearer,
  shownInTotal,
  shownLess,
  shownMore,
  shownOrdered,
  shownPrice,
  SUPPLIER,
  WAITING,
  WITHOUT_ORDER,
} from '../../support/purchase-pages.js';
import { PURCHASE_ORDERS, SUPPLIERS } from '../../support/purchases-api.js';
import { expect, type Purchases, test } from '../../support/purchases-system.js';
import { PHONE_WIDTH } from '../../support/readability.js';
import { ADVICE, PAGE_UPDATE_TIMEOUT_MS } from '../../support/status-page.js';
import { documentLine, documentOf, minutesAgo } from '../../support/stock-api.js';
import { ITEM, shownAverage, shownChange, shownMoney, shownQuantity, WAREHOUSE, WHO } from '../../support/stock-pages.js';
import { ANNA, CHICKEN, OLGA, PETR } from '../../support/stock-system.js';

/** A person with a phone: from an agreement to what has really come. Everything goes through the real server and database. */
test.describe.configure({ mode: 'default', timeout: 90_000 });
test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true });

const DAY_MS = 24 * 3_600_000;

function pagesOf(purchases: Purchases, page: Page): PurchasePages {
  return new PurchasePages(page, purchases.stock.system.webUrl);
}

test('S1: from the agreed price over the order and the receipt to the differences', async ({ page, pageLine, purchases, stock }) => {
  const [supplier, warehouse, chicken] = [purchases.supplier(), stock.newWarehouse(), await stock.item(CHICKEN)];
  await stock.record('stocktake', documentOf(warehouse, [documentLine(chicken, '5', '340')], { happenedAt: minutesAgo(30) }));
  const pages = pagesOf(purchases, page);
  const photograph = async (name: string) => test.info().attach(name, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
  await pages.open('stock');
  await pages.choose(WAREHOUSE, warehouse.name);

  await test.step('the agreed price: 350 for a kilogram, from today', async () => {
    await pages.goToPurchases();
    await pages.start('purchases/price');
    await pages.choose(WHO, OLGA);
    await pages.choose(SUPPLIER, supplier.name);
    await pages.choose(ITEM, CHICKEN);
    await pages.price().fill('350');
    await expect(pages.validFrom, 'it begins today unless told otherwise').toHaveValue(await purchases.api.today());
    await expect(pages.validTo).toHaveValue('');
    await pages.mainButton.tap();
    await expect.poll(async () => (await purchases.api.supplier(supplier)).prices).toMatchObject([{ name: CHICKEN, price: '350', validTo: null }]);
    await pages.expectText(/записан|сохранен|сохранён/i);
    await photograph('agreed');
  });

  await test.step('the order: 10 kg', async () => {
    await pages.goToPurchases();
    await pages.start('purchases/order');
    expect(await pages.chosen(WAREHOUSE), 'the warehouse of the page «Склад» is suggested').toContain(warehouse.name);
    await pages.choose(WHO, ANNA);
    await pages.choose(WAREHOUSE, warehouse.name);
    await pages.choose(SUPPLIER, supplier.name);
    await pages.choose(ITEM, CHICKEN);
    await pages.expectText(shownPrice('350'));
    await pages.quantity().fill('10');
    await pages.expectText(shownMoney('3500'));
    await photograph('order');
    await pages.mainButton.tap();
    await expect.poll(async () => (await purchases.api.orders())[0]).toMatchObject({ supplier, warehouse, state: 'waiting', lines: [{ quantity: '10', agreedPrice: '350' }] });
    await pages.expectText(/не отправля|передайте|позвоните|сообщите/i);
    await photograph('ordered');
  });

  await test.step('it waits, and the stock is still 5 kg', async () => {
    await pages.goToPurchases();
    const order = await pages.waitForBlock([named(supplier), named(warehouse), named(chicken), shownQuantity('10'), shownPrice('350')]);
    expect(order.text, 'nothing is compared yet').not.toMatch(/меньше|дороже|не привезли|договаривались/i);
    await pages.expectPart(named(supplier), WAITING);
    await pages.goTo('stock');
    await pages.waitForBlock([named(chicken), shownQuantity('5'), shownAverage('340.00')]);
    await pages.goToPurchases();
    await photograph('waiting');
  });

  await test.step('the receipt: 9.5 kg at 360, and nothing is filled in beforehand', async () => {
    await pages.signIn(PETR);
    await pages.receiveOrder(supplier);
    expect(await pages.chosen(WAREHOUSE)).toContain(warehouse.name);
    await pages.waitForBlock([named(chicken), shownOrdered('10'), /договор/i, shownPrice('350')]);
    expect(await pages.linesCount).toBe(1);
    await expect(pages.quantity()).toHaveValue('');
    await expect(pages.price()).toHaveValue('');
    await pages.expectNoText(OFF_AGREEMENT);
    await pages.choose(WHO, PETR);
    await pages.quantity().fill('9,5');
    await pages.price().fill('360');
    await photograph('receipt');
    await pages.mainButton.tap();
    await pages.expectText(shownChange('5', { quantity: '14.5', cost: '5120', averagePrice: '353.10' }));
    for (const words of [shownLess('0.5'), shownDearer('10'), shownInTotal('95')]) await pages.expectText(words);
    await photograph('received');
  });

  await test.step('the purchases say the same, and so does the stock', async () => {
    await pages.goToPurchases();
    await pages.waitForBlock([named(supplier), named(chicken), shownLess('0.5'), shownDearer('10'), shownInTotal('95')]);
    await pages.expectPart(named(supplier), RECEIVED);
    await pages.expectNoText(FOREIGN_WORDS);
    await photograph('compared');
    await pages.goTo('stock');
    await pages.waitForBlock([named(chicken), shownQuantity('14.5'), shownAverage('353.10'), shownMoney('5120')]);
  });

  await test.step('the journal: who agreed, who ordered and who received', async () => {
    await pages.goTo('journal');
    const receipt = await pages.waitForBlock([named(warehouse), named(supplier), /при[её]м/i, new RegExp(PETR), shownQuantity('9.5')]);
    expect(receipt.text).not.toMatch(OFF_AGREEMENT);
    const order = await pages.waitForBlock([named(warehouse), named(supplier), /заказ/i, new RegExp(ANNA), shownQuantity('10'), shownPrice('350')]);
    const price = await pages.waitForBlock([named(supplier), /договор/i, new RegExp(OLGA), named(chicken), shownPrice('350')]);
    expect(price.text, 'an agreement belongs to no warehouse').not.toMatch(named(warehouse));
    expect(receipt.bottom).toBeLessThanOrEqual(order.top + 1);
    expect(order.bottom).toBeLessThanOrEqual(price.top + 1);
    await pages.expectNoText(FOREIGN_WORDS);
    await photograph('journal');
  });

  expect(pageLine.sent.map(({ path }) => path)).toEqual(['/api/agreed-prices', '/api/purchase-orders', '/api/goods-receipts']);
  expect((await purchases.api.orders())[0]).toMatchObject({ overpaid: '95', lines: [{ quantityDifference: '-0.5', prices: [{ priceDifference: '10' }] }] });
});

test('several items: what is removed has not come, what is added nobody has ordered, and all of it is told in words', async ({ page, purchases }) => {
  const { meat, oil, eggs } = await purchases.goods();
  const garlic = await purchases.kitchen.goods();
  const deal = await purchases.deal([[meat, '10', '350'], [eggs, '30', '12'], [oil, '2', '250']]);
  const pages = pagesOf(purchases, page);
  await pages.signIn(PETR);
  await pages.openPurchases();
  await pages.receiveOrder(deal.supplier);
  await expect(pages.quantity(2)).toBeVisible();
  expect(await pages.linesCount, 'a line for every ordered item').toBe(3);
  for (const [item, quantity, price] of [[meat, '10', '350'], [eggs, '30', '12'], [oil, '2', '250']] as const) {
    await pages.waitForBlock([named(item), shownOrdered(quantity, item.unit), shownPrice(price, item.unit)]);
  }

  await pages.expectNoText(NOT_COME);
  await pages.removeLine(2);
  await pages.waitForBlock([named(oil), NOT_COME]);
  await pages.addLine();
  await pages.choose(ITEM, garlic.name, (await pages.main.getByRole('combobox', { name: ITEM }).count()) - 1);
  await pages.expectText(NOT_ORDERED);
  await pages.choose(WHO, PETR);
  for (const [index, [quantity, price]] of [['12,5', '349,5'], ['30', '12'], ['1', '200']].entries()) {
    await pages.quantity(index).fill(quantity ?? '');
    await pages.price(index).fill(price ?? '');
  }
  await pages.mainButton.tap();

  await expect.poll(async () => (await deal.shown()).state).toBe('received');
  expect(await deal.shown()).toMatchObject({
    lines: [{ received: '12.5', quantityDifference: '2.5', overpaid: '-6.25' }, { received: '30', overpaid: '0' }, { received: '0', quantityDifference: '-2' }],
    notOrdered: [{ stockItemId: garlic.id, received: '1' }],
  });
  const words = async () => {
    const meatBlock = await pages.waitForBlock([named(meat), shownMore('2.5'), shownCheaper('0.5'), shownInTotal('6.25')]);
    expect(meatBlock.text, 'only this item').not.toMatch(named(oil));
    await pages.waitForBlock([named(oil), NOT_COME]);
    await pages.waitForBlock([named(garlic), NOT_ORDERED]);
    await pages.expectNoText(FOREIGN_WORDS);
    await pages.expectNoText(AS_AGREED);
  };
  await words();
  await pages.goToPurchases();
  await pages.waitForBlock([named(deal.supplier), shownMore('2.5')]);
  await pages.waitForBlock([named(deal.supplier), named(oil), NOT_COME]);
  await pages.waitForBlock([named(deal.supplier), named(garlic), NOT_ORDERED]);
});

test('the rest comes later: the same order is received once more, and everything is added up', async ({ page, purchases, stock }) => {
  const { meat } = await purchases.goods();
  const deal = await purchases.deal([[meat, '10', '350']]);
  await deal.receive([[meat, '6', '350']], 30);
  const pages = pagesOf(purchases, page);
  await pages.openPurchases();
  await pages.waitForBlock([named(deal.supplier), shownLess('4')]);

  await pages.signIn(PETR);
  await pages.receiveOrder(deal.supplier);
  await pages.waitForBlock([named(meat), shownOrdered('10'), /уже привезли/i, shownQuantity('6')]);
  await expect(pages.quantity()).toHaveValue('');
  await pages.choose(WHO, PETR);
  await pages.quantity().fill('4');
  await pages.price().fill('350');
  await pages.mainButton.tap();

  await expect.poll(async () => (await deal.shown()).receipts.length).toBe(2);
  await pages.expectText(AS_AGREED);
  await pages.goToPurchases();
  await pages.waitForBlock([named(deal.supplier), AS_AGREED]);
  await expect(pages.receiveButton(deal.supplier), 'nothing is missing any more').toHaveCount(0);
  expect(await stock.onlyRow(deal.warehouse)).toMatchObject({ quantity: '10', cost: '3500' });
});

test('a receipt without an order: nothing stands in the way, and it is marked everywhere', async ({ page, pageLine, purchases, stock }) => {
  const [warehouse, { meat }] = [stock.newWarehouse(), await purchases.goods()];
  const deal = await purchases.deal([[meat, '10', '350']], warehouse);
  const pages = pagesOf(purchases, page);
  await pages.signIn(PETR);
  await pages.open('stock/receipt');
  await pages.choose(WAREHOUSE, warehouse.name);
  expect(await pages.chosenOrder()).toContain(WITHOUT_ORDER);
  expect(await pages.offered(ORDER), 'the order that waits for this warehouse').toMatch(named(deal.supplier));
  await pages.expectText(OFF_AGREEMENT);
  await pages.choose(WHO, PETR);
  await pages.fillLine({ item: meat.name, quantity: '2,125', price: '400' });
  await pages.mainButton.tap();
  await pages.expectText(shownChange('0', { quantity: '2.125', cost: '850', averagePrice: '400.00' }));

  expect(pageLine.sent[0]?.body).not.toHaveProperty('purchaseOrderId');
  expect(await deal.shown()).toMatchObject({ state: 'waiting' });
  await pages.goToPurchases();
  await pages.waitForBlock([named(warehouse), new RegExp(PETR), named(meat), shownQuantity('2.125'), shownPrice('400')]);
  await pages.expectPart(shownQuantity('2.125'), OFF_AGREEMENT);
  await pages.goTo('journal');
  await pages.waitForBlock([named(warehouse), shownQuantity('2.125'), OFF_AGREEMENT]);
});

test('the page of purchases updates itself: a new order, its receipt and a corrected price', async ({ page, purchases }) => {
  const { meat } = await purchases.goods();
  const pages = pagesOf(purchases, page);
  await pages.openPurchases();
  const deal = await purchases.deal([[meat, '10', '350']]);
  await pages.expectPart(named(deal.supplier), WAITING, PAGE_UPDATE_TIMEOUT_MS);

  const receipt = await deal.receive([[meat, '10', '3600']]);
  await pages.waitForBlock([named(deal.supplier), shownDearer('3250'), shownInTotal('32500')], PAGE_UPDATE_TIMEOUT_MS);
  await pages.expectPart(named(deal.supplier), RECEIVED);
  await deal.correct(receipt, { 1: '350' });
  await pages.waitForBlock([named(deal.supplier), AS_AGREED], PAGE_UPDATE_TIMEOUT_MS);
});

test.describe('a new order', () => {
  test('only what is agreed for today can be ordered, and the sum follows the quantities', async ({ page, purchases, stock }) => {
    const [supplier, { meat, eggs, oil }, warehouse, today] = [purchases.supplier(), await purchases.goods(), stock.newWarehouse(), await purchases.api.today()];
    await purchases.agree(supplier, meat, '350.5');
    await purchases.agree(supplier, eggs, '12');
    await purchases.agree(supplier, oil, '250', { validFrom: dayAfter(today, 1) });
    const pages = pagesOf(purchases, page);
    await pages.openPurchases('purchases/order');
    await pages.choose(WHO, ANNA);
    await pages.choose(WAREHOUSE, warehouse.name);
    await pages.choose(SUPPLIER, supplier.name);
    const offered = await pages.offered(ITEM);
    expect(offered).toMatch(named(meat));
    expect(offered).toMatch(named(eggs));
    expect(offered, 'it begins tomorrow').not.toMatch(named(oil));
    expect(offered, 'nobody has agreed on it').not.toMatch(new RegExp(CHICKEN));

    await pages.fillOrderLine(meat, '9,5');
    await pages.expectText(shownMoney('3329.75'));
    await pages.addLine();
    await pages.fillOrderLine(eggs, '30', 1);
    await pages.expectText(shownMoney('3689.75'));
    await pages.expectText(shownPrice('12', 'piece'));
    await pages.mainButton.tap();
    await expect.poll(async () => (await purchases.api.orders()).find((order) => order.supplier.id === supplier.id)).toMatchObject({
      warehouse,
      userName: ANNA,
      lines: [{ stockItemId: meat.id, quantity: '9.5', agreedPrice: '350.5' }, { stockItemId: eggs.id, quantity: '30', agreedPrice: '12' }],
    });
  });

  test('a supplier without a price: the page says so and leads to the price', async ({ page, purchases }) => {
    const [first, second, { meat }] = [purchases.supplier(), purchases.supplier(), await purchases.goods()];
    await purchases.agree(first, meat, '350');
    const pages = pagesOf(purchases, page);
    await pages.openPurchases('purchases/order');
    await pages.choose(SUPPLIER, first.name);
    await expect(pages.quantity()).toBeVisible();

    await pages.choose(SUPPLIER, second.name);
    await pages.expectText(/(нет|без|не записан)[^.]{0,30}цен|цен[^.]{0,30}(нет|не)/i);
    await pages.action(/цен/i).first().tap();
    await expect(pages.purchaseHeading('purchases/price')).toBeVisible();
  });

  test('the price has changed since the page has shown it: the new one is shown, and it takes one more press', async ({ page, pageLine, purchases, stock }) => {
    const [supplier, { meat }, warehouse] = [purchases.supplier(), await purchases.goods(), stock.newWarehouse()];
    await purchases.agree(supplier, meat, '350');
    const pages = pagesOf(purchases, page);
    await pages.openPurchases('purchases/order');
    await pages.choose(WHO, ANNA);
    await pages.choose(WAREHOUSE, warehouse.name);
    await pages.choose(SUPPLIER, supplier.name);
    await pages.fillOrderLine(meat, '10');
    await pages.expectText(shownPrice('350'));
    // The page must not hear of it by itself.
    const release = pageLine.holdQuestions(SUPPLIERS);
    await purchases.agree(supplier, meat, '365');
    const orders = async () => (await purchases.api.orders()).filter((order) => order.supplier.id === supplier.id);

    await pages.mainButton.tap();
    await expect.poll(() => pageLine.sent.length).toBe(1);
    release();
    await pages.expectText(/измени/i);
    await pages.expectText(shownPrice('365'));
    await pages.expectNoText(FOREIGN_WORDS);
    await expect(pages.quantity()).toHaveValue('10');
    expect(await orders(), 'nobody has agreed to the new price yet').toEqual([]);

    await pages.mainButton.tap();
    await expect.poll(orders).toMatchObject([{ lines: [{ quantity: '10', agreedPrice: '365' }] }]);
  });
});

test.describe('an agreed price', () => {
  test('the price in force is shown, and a new one takes its place from its first day on', async ({ page, purchases }) => {
    const [supplier, { meat, eggs }, today] = [purchases.supplier(), await purchases.goods(), await purchases.api.today()];
    await purchases.agree(supplier, meat, '350.5');
    const pages = pagesOf(purchases, page);
    await pages.openPurchases('purchases/price');
    await pages.choose(WHO, OLGA);
    await pages.choose(SUPPLIER, supplier.name);
    await pages.choose(ITEM, eggs.name);
    await pages.expectNoText(shownPrice('350.5'));
    await pages.choose(ITEM, meat.name);
    await pages.expectText(shownPrice('350.5'));
    await pages.expectText(/включительно/i);

    await pages.price().fill('365');
    await pages.validFrom.fill(dayAfter(today, 1));
    await pages.validTo.fill(dayAfter(today, 30));
    await pages.mainButton.tap();
    const shown = async () => (await purchases.api.supplier(supplier)).prices.map(({ price, validFrom, validTo }) => [price, validFrom, validTo]);
    await expect.poll(shown).toEqual([['350.5', '2020-01-01', null], ['365', dayAfter(today, 1), dayAfter(today, 30)]]);
  });

  test('today is the day of the group, also on a phone that is two days ahead', async ({ page, purchases }) => {
    await giveOwnClock(page, 2 * DAY_MS);
    const pages = pagesOf(purchases, page);
    await pages.openPurchases('purchases/price');

    await expect(pages.validFrom).toHaveValue(await purchases.api.today());
  });

  test('a last day before the first one is a mistake, and nothing is sent', async ({ page, pageLine, purchases }) => {
    const [supplier, { meat }] = [purchases.supplier(), await purchases.goods()];
    const pages = pagesOf(purchases, page);
    await pages.openPurchases('purchases/price');
    await pages.choose(WHO, OLGA);
    await pages.choose(SUPPLIER, supplier.name);
    await pages.choose(ITEM, meat.name);
    await pages.price().fill('350');
    await pages.validFrom.fill('2026-02-02');
    const calm = await pages.textsNear(pages.validTo);
    await pages.validTo.fill('2026-02-01');
    await pages.validTo.blur();
    if (await pages.mainButton.isEnabled()) await pages.mainButton.tap();
    const message = async () => (await pages.textsNear(pages.validTo)).filter((text) => !calm.includes(text)).join(' ');
    await expect.poll(message, 'a message next to the last day').toMatch(/[а-яё]{3,}/i);
    expect(pageLine.sent).toEqual([]);

    await pages.validTo.fill('2026-02-02');
    await pages.mainButton.tap();
    await expect.poll(() => pageLine.sent.length).toBe(1);
    expect(pageLine.sent[0]?.body).toMatchObject({ validFrom: '2026-02-02', validTo: '2026-02-02' });
  });
});

test.describe('the choice of an order in a receipt', () => {
  test('only orders that wait for the chosen warehouse are offered', async ({ page, pageLine, purchases, stock }) => {
    const { meat, eggs } = await purchases.goods();
    const [here, elsewhere] = [await purchases.deal([[meat, '10', '350']]), await purchases.deal([[eggs, '30', '12']])];
    const done = await purchases.deal([[meat, '1', '350']], here.warehouse);
    await done.receive([[meat, '1', '350']]);
    const pages = pagesOf(purchases, page);
    await pages.signIn(PETR);
    await pages.open('stock/receipt');
    await pages.choose(WAREHOUSE, here.warehouse.name);
    await expect.poll(() => pages.offered(ORDER)).toMatch(named(here.supplier));
    const offered = await pages.offered(ORDER);
    expect(offered).toContain(WITHOUT_ORDER);
    expect(offered, 'it waits for another warehouse').not.toMatch(named(elsewhere.supplier));
    expect(offered, 'it does not wait any more').not.toMatch(named(done.supplier));

    await pages.choose(ORDER, here.supplier.name);
    await pages.waitForBlock([named(meat), shownOrdered('10')]);
    await pages.choose(WHO, PETR);
    await pages.quantity().fill('1');
    await pages.price().fill('350');
    // The order stays with its warehouse, what was typed stays with the person.
    const empty = stock.newWarehouse();
    await pages.open('stock/receipt');
    await pages.choose(WAREHOUSE, empty.name);
    expect(await pages.chosenOrder()).toContain(WITHOUT_ORDER);
    await expect(pages.quantity()).toHaveValue('1');
    await pages.mainButton.tap();
    await expect.poll(() => stock.onlyRow(empty)).toMatchObject({ quantity: '1' });
    expect(pageLine.sent.at(-1)?.body).not.toHaveProperty('purchaseOrderId');
  });

  test('what has been typed is not lost when an order is chosen, and an untouched line makes room for it', async ({ page, purchases }) => {
    const { meat, eggs } = await purchases.goods();
    const deal = await purchases.deal([[meat, '10', '350'], [eggs, '30', '12']]);
    const pages = pagesOf(purchases, page);
    await pages.open('stock/receipt');
    await pages.choose(WAREHOUSE, deal.warehouse.name);
    await pages.fillLine({ item: eggs.name, quantity: '29', price: '12,5' });
    await pages.addLine();

    await pages.choose(ORDER, deal.supplier.name);
    await expect.poll(() => pages.linesCount, 'a line for each of the two ordered items').toBe(2);
    const typed = async () => {
      const indices = Array.from({ length: await pages.linesCount }, (_, index) => index);
      return Promise.all(indices.map(async (index) => `${await pages.quantity(index).inputValue()} at ${await pages.price(index).inputValue()}`));
    };
    expect((await typed()).toSorted()).toEqual([' at ', '29 at 12,5']);

    await pages.choose(ORDER, WITHOUT_ORDER);
    await expect.poll(typed, 'still there without the order').toEqual(['29 at 12,5']);
    await pages.expectText(OFF_AGREEMENT);
  });

  test('«Принять» with another receipt half written: nothing of it is lost without a word', async ({ page, pageLine, purchases, stock }) => {
    const { meat, eggs } = await purchases.goods();
    const [deal, other] = [await purchases.deal([[meat, '10', '350']]), stock.newWarehouse()];
    const pages = pagesOf(purchases, page);
    await pages.open('stock/receipt');
    await pages.choose(WAREHOUSE, other.name);
    await pages.fillLine({ item: eggs.name, quantity: '29', price: '12,5' });

    await pages.goToPurchases();
    await pages.receiveButton(deal.supplier).tap();
    await expect(pages.heading('stock/receipt')).toBeVisible();
    await pages.expectText(/черновик/i);
    const quantities = async () => Promise.all((await pages.main.getByRole('textbox', { name: /колич/i }).all()).map((field) => field.inputValue()));
    await expect.poll(quantities).toContain('29');
    expect(pageLine.sent).toEqual([]);
  });
});

test('nothing is ordered yet: what an order is for and what to do first', async ({ page, pageLine, purchases }) => {
  pageLine.answerWith({ [PURCHASE_ORDERS]: { orders: [] }, '/api/off-agreement-receipts': { receipts: [] } });
  const pages = pagesOf(purchases, page);
  await pages.openPurchases();

  await pages.expectText(/заказ/i);
  await pages.expectText(/сравн|свер|отлич|на сколько|дороже/i);
  await pages.expectText(ADVICE);
  await expect(pages.action(/^заказать/i).first()).toBeVisible();
  await expect(pages.action(/договорная цена/i).first()).toBeVisible();
});
