import { randomUUID } from 'node:crypto';

import type { Page } from '@playwright/test';

import { named } from '../../support/kitchen-pages.js';
import { PageLine } from '../../support/page-line.js';
import { FULL, LISTS, WAITING_ORDER, WAREHOUSE_NAME } from '../../support/prepared-purchases.js';
import { AS_AGREED, NOT_COME, ORDER, PurchasePages, shownLess, shownOrdered, WITHOUT_ORDER } from '../../support/purchase-pages.js';
import { PURCHASE_ORDERS } from '../../support/purchases-api.js';
import { expect, type Purchases, test } from '../../support/purchases-system.js';
import { shownQuantity, WAREHOUSE, WHO } from '../../support/stock-pages.js';
import { ANNA, PETR } from '../../support/stock-system.js';

/** How a person gets from an order to its receipt and back, and what may get lost on the way. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

function pagesOf(purchases: Purchases, page: Page): PurchasePages {
  return new PurchasePages(page, purchases.stock.system.webUrl);
}

test('«Принять» in a new tab opens the receipt of this order there and changes nothing here', async ({ page, purchases }) => {
  const { meat } = await purchases.goods();
  const deal = await purchases.deal([[meat, '10', '350']]);
  const pages = pagesOf(purchases, page);
  await pages.openPurchases();
  await expect.soft(pages.receiveButton(deal.supplier)).toHaveAttribute('href', `/stock/receipt?order=${deal.body.id}`);

  await test.step('the old tab', async () => {
    const opened = page.context().waitForEvent('page');
    await pages.receiveButton(deal.supplier).click({ modifiers: ['ControlOrMeta'] });
    await (await opened).close();
    await expect(pages.purchaseHeading('purchases')).toBeVisible();
    await pages.goTo('stock');
    await pages.startDocument('stock/receipt');
    expect(await pages.chosenOrder(), 'nobody has opened the order here').toContain(WITHOUT_ORDER);
  });

  await test.step('the new tab', async () => {
    // Opened by the scenario, so that its questions do not leave from the browser either.
    const tab = await page.context().newPage();
    const line = new PageLine(tab);
    await line.connect();
    const other = pagesOf(purchases, tab);
    await other.openReceiptOf(deal.body.id);
    await expect.poll(() => other.chosenOrder()).toMatch(named(deal.supplier));
    expect(await other.chosen(WAREHOUSE)).toContain(deal.warehouse.name);
    await other.waitForBlock([named(meat), shownOrdered('10')]);
    await line.disconnect();
  });
});

test.describe('the receipt of an order by its address', () => {
  test('what has been typed survives the way back and loading the page again', async ({ page, purchases }) => {
    const { meat, eggs } = await purchases.goods();
    const deal = await purchases.deal([[meat, '10', '350'], [eggs, '30', '12']]);
    const pages = pagesOf(purchases, page);
    await pages.openPurchases();
    await pages.openReceiptOf(deal.body.id);
    await expect.poll(() => pages.linesCount, 'the address has brought the order').toBe(2);
    await pages.choose(WHO, ANNA);
    await pages.quantity().fill('7');
    await pages.price().fill('351');
    const expectTyped = async (when: string) => {
      await expect(pages.heading('stock/receipt')).toBeVisible();
      await expect(pages.quantity(), when).toHaveValue('7');
      await expect(pages.price(), when).toHaveValue('351');
      expect(await pages.linesCount, when).toBe(2);
      expect(await pages.chosenOrder(), when).toMatch(named(deal.supplier));
    };

    await page.goBack();
    await expect(pages.purchaseHeading('purchases')).toBeVisible();
    await page.goForward();
    await expectTyped('after the way back');
    await pages.openReceiptOf(deal.body.id);
    await expectTyped('after the same address once more');
  });

  test('a draft of something else stays, and the page says so', async ({ page, purchases, stock }) => {
    const { meat, eggs } = await purchases.goods();
    const [deal, other] = [await purchases.deal([[meat, '10', '350']]), stock.newWarehouse()];
    const pages = pagesOf(purchases, page);
    await pages.open('stock/receipt');
    await pages.choose(WAREHOUSE, other.name);
    await pages.fillLine({ item: eggs.name, quantity: '29', price: '12,5' });

    await pages.openReceiptOf(deal.body.id);
    await pages.expectText(/черновик/i);
    await pages.expectText(named(deal.supplier));
    await expect(pages.quantity()).toHaveValue('29');
  });

  test('an order that nobody knows: the page says so, and goods can be received without an order', async ({ page, purchases, stock }) => {
    const [{ meat }, warehouse] = [await purchases.goods(), stock.newWarehouse()];
    const pages = pagesOf(purchases, page);
    await pages.openReceiptOf(randomUUID());

    await pages.waitForBlock([/заказ/i, /не найден|нет такого|заказа нет|не знает|больше нет/i]);
    expect(await pages.chosenOrder()).toContain(WITHOUT_ORDER);
    await pages.choose(WHO, PETR);
    await pages.choose(WAREHOUSE, warehouse.name);
    await pages.fillLine({ item: meat.name, quantity: '1', price: '350' });
    await pages.mainButton.click();
    await expect.poll(() => stock.onlyRow(warehouse)).toMatchObject({ quantity: '1' });
  });
});

test('an order of another warehouse than the one looked at last: from now on this one is looked at', async ({ page, purchases, stock }) => {
  const { meat } = await purchases.goods();
  const [deal, other] = [await purchases.deal([[meat, '10', '350']]), stock.newWarehouse()];
  const pages = pagesOf(purchases, page);
  await pages.open('stock');
  await pages.choose(WAREHOUSE, other.name);

  await pages.goToPurchases();
  await pages.receiveOrder(deal.supplier);
  await pages.quantity().fill('5');
  await pages.expectNoText(/черновик/i);
  await pages.goTo('stock');
  expect(await pages.chosen(WAREHOUSE)).toContain(deal.warehouse.name);
});

test('two receipts of one order in one tab: the numbers of the first never stand for the second', async ({ page, pageLine, purchases }) => {
  const { meat } = await purchases.goods();
  const deal = await purchases.deal([[meat, '10', '350']]);
  const pages = pagesOf(purchases, page);
  await pages.signIn(PETR);
  const receive = async (quantity: string) => {
    await pages.receiveOrder(deal.supplier);
    await pages.choose(WHO, PETR);
    await pages.quantity().fill(quantity);
    await pages.price().fill('350');
    await pages.mainButton.click();
  };
  await pages.openPurchases();
  await receive('6');
  await pages.expectText(shownLess('4'));

  await pages.goToPurchases();
  // The answer about the order takes its time.
  const release = pageLine.holdQuestions(`${PURCHASE_ORDERS}/${deal.body.id}`);
  await receive('4');
  await pages.expectText(/стало/i);
  await pages.expectText(shownQuantity('10'));
  await pages.expectNoText(shownLess('4'));
  release();
  await pages.expectText(AS_AGREED);
});

test('«Вернуть» puts the finger into the quantity of the line, and after the receipt there is a way back to the purchases', async ({ page, purchases }) => {
  const { meat, oil } = await purchases.goods();
  const deal = await purchases.deal([[meat, '10', '350'], [oil, '2', '250']]);
  const pages = pagesOf(purchases, page);
  await pages.signIn(PETR);
  await pages.openPurchases();
  await pages.receiveOrder(deal.supplier);
  await expect(pages.quantity(1)).toBeVisible();
  await pages.removeLine(0);
  await pages.waitForBlock([named(meat), NOT_COME]);
  await pages.quantity().fill('2');
  await pages.price().fill('250');

  await pages.action(/вернуть/i).first().click();
  await expect(pages.quantity(1)).toBeVisible();
  const focused = pages.main.getByRole('textbox', { name: /колич/i }).and(page.locator(':focus'));
  await expect.soft(focused, 'the finger is in a quantity').toHaveCount(1);
  if ((await focused.count()) === 1) expect.soft(await focused.inputValue(), 'of the line that came back').toBe('');

  await pages.removeLine((await pages.quantity().inputValue()) === '' ? 0 : 1);
  await pages.choose(WHO, PETR);
  await pages.mainButton.click();
  await pages.expectText(/стало/i);
  const way = pages.action(/закупки/i).first();
  await expect(way).toBeVisible();
  await way.click();
  await expect(pages.purchaseHeading('purchases')).toBeVisible();
});

test('one line too many: the page says how many there may be and how many there are, and sends nothing', async ({ page, pageLine, stock }) => {
  const MOST_LINES = 200;
  const [line] = WAITING_ORDER.lines;
  if (!line) throw new Error('The order has lines');
  const items = Array.from({ length: MOST_LINES }, (_, index) => ({
    stockItemId: `01990000-0000-7000-8000-000000001${String(index).padStart(3, '0')}`,
    name: `Товар №${index + 1}`,
    unit: 'kg',
  }));
  const [extra] = LISTS['/api/stock-items'].stockItems;
  if (!extra) throw new Error('There are goods');
  pageLine.answerWith({
    ...FULL,
    '/api/stock-items': { stockItems: [extra, ...items.map(({ stockItemId, ...item }) => ({ id: stockItemId, ...item, kind: 'goods' }))] },
    [PURCHASE_ORDERS]: { orders: [{ ...WAITING_ORDER, lines: items.map((item) => ({ ...line, ...item, quantity: '1', agreedPrice: '10' })) }] },
  });
  // Typing four hundred numbers would take long: a draft with all lines but one of the order and one more.
  const typed = [{ stockItemId: extra.id }, ...items.slice(1)].map(({ stockItemId }, index) => ({ key: `line-${index}`, stockItemId, quantity: '1', price: '10' }));
  const [person] = LISTS['/api/users'].users;
  const user = person?.id;
  // The draft names a person of the prepared list, so that one has to be signed in.
  // An owner with all of it, in the form of ticket 19: its page decides by `access` what is open.
  const sections = ['menu', 'sale_prices', 'recipes', 'suppliers', 'purchase_orders', 'goods_receipts', 'stock', 'sales_and_shifts', 'employees_and_roles', 'period_closing', 'group_structure'];
  const access = {
    role: 'owner',
    scope: { wholeGroup: true, cities: [], venues: [] },
    sections: { ...Object.fromEntries(sections.map((section) => [section, 'decides'])), cost: 'sees' },
  };
  pageLine.answerWith({ '/api/session': { user: { ...person, phone: null, isOwner: true, access } } });
  const draft = { id: randomUUID(), entered: { userId: user, warehouseId: WAITING_ORDER.warehouse.id, lines: typed } };
  await page.addInitScript((value) => sessionStorage.setItem('rms:draft:goods_receipt', value), JSON.stringify(draft));
  const pages = new PurchasePages(page, stock.system.webUrl);
  await pages.open('stock/receipt');
  expect(await pages.chosen(WAREHOUSE)).toContain(WAREHOUSE_NAME);
  await pages.choose(ORDER, WAITING_ORDER.supplier.name);
  await expect.poll(() => pages.linesCount).toBe(MOST_LINES + 1);
  const empty = await pages.main.getByRole('textbox', { name: /колич/i }).evaluateAll((fields) => fields.findIndex((field) => field instanceof HTMLInputElement && field.value === ''));
  await pages.quantity(empty).fill('1');
  await pages.price(empty).fill('10');

  await pages.mainButton.click();
  await pages.waitForBlock([/(?<!\d)200(?!\d)/, /(?<!\d)201(?!\d)/, /строк/i]);
  expect(pageLine.sent).toEqual([]);
});
