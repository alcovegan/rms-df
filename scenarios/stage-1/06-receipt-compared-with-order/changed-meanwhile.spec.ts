import type { Page } from '@playwright/test';

import { dayAfter } from '../../support/kitchen-api.js';
import { named } from '../../support/kitchen-pages.js';
import { FOREIGN_WORDS, PurchasePages, shownDay, shownPrice, SUPPLIER } from '../../support/purchase-pages.js';
import { expect, type Purchases, test } from '../../support/purchases-system.js';
import { PHONE_WIDTH } from '../../support/readability.js';
import { PAGE_UPDATE_TIMEOUT_MS } from '../../support/status-page.js';
import type { Named } from '../../support/stock-api.js';
import { ITEM, shownMoney, WAREHOUSE, WHO } from '../../support/stock-pages.js';
import { ANNA, OLGA, PETR } from '../../support/stock-system.js';

/** Something changes while a form is open, or will change because of it: the page tells it before the button does anything. */
test.describe.configure({ mode: 'default', timeout: 60_000 });
test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true });

function pagesOf(purchases: Purchases, page: Page): PurchasePages {
  return new PurchasePages(page, purchases.stock.system.webUrl);
}

/** A few sentences that say all of it themselves: the lists of the form have the names of all items too. */
async function expectNote(pages: PurchasePages, ...facts: readonly RegExp[]): Promise<string> {
  const { text } = await pages.waitForBlock(facts, PAGE_UPDATE_TIMEOUT_MS);
  expect(text, 'the note itself names everything').not.toMatch(/кто (записывает|заказывает)/i);
  return text;
}

test.describe('the agreed price changes by itself while somebody writes an order', () => {
  /** An order that is written but not sent. */
  async function writeOrder(purchases: Purchases, page: Page, items: readonly (readonly [Named, string])[]) {
    const [supplier, warehouse, today] = [purchases.supplier(), purchases.stock.newWarehouse(), await purchases.api.today()];
    for (const [item, price] of items) await purchases.agree(supplier, item, price);
    const pages = pagesOf(purchases, page);
    await pages.openPurchases('purchases/order');
    await pages.choose(WHO, ANNA);
    await pages.choose(WAREHOUSE, warehouse.name);
    await pages.choose(SUPPLIER, supplier.name);
    for (const [index, [item]] of items.entries()) {
      if (index > 0) await pages.addLine();
      await pages.fillOrderLine(item, '10', index);
    }
    const recorded = async () => (await purchases.api.orders()).filter((order) => order.supplier.id === supplier.id);
    return { pages, supplier, today, recorded };
  }

  const WAYS: Readonly<Record<string, (pages: PurchasePages) => Promise<void>>> = {
    'the form is open': (pages) => pages.lookAgain(),
    'the draft is opened again': (pages) => pages.openPurchases('purchases/order'),
  };
  for (const [way, see] of Object.entries(WAYS)) {
    test(`${way}: both prices are shown, the first press records nothing, the second one orders at the new price`, async ({ page, pageLine, purchases }) => {
      const { meat } = await purchases.goods();
      const { pages, supplier, today, recorded } = await writeOrder(purchases, page, [[meat, '350']]);
      await pages.expectText(shownMoney('3500'));
      const [seen] = (await purchases.api.supplier(supplier)).prices;
      await purchases.agree(supplier, meat, '777', { validFrom: today });

      await see(pages);
      await pages.waitForBlock([shownPrice('777'), /было[^\d]{0,10}350 ₽/i], PAGE_UPDATE_TIMEOUT_MS);
      await pages.expectText(shownMoney('7770'));
      await pages.mainButton.tap();
      await expect.poll(() => pageLine.sent.length).toBe(1);
      expect(pageLine.sent[0]?.body, 'the price that was seen when the item was chosen').toMatchObject({ lines: [{ agreedPriceId: seen?.id }] });
      await pages.expectText(/измени/i);
      expect(await recorded(), 'nobody has agreed to the new price yet').toEqual([]);
      await expect(pages.quantity()).toHaveValue('10');
      await pages.expectText(shownPrice('777'));

      await pages.mainButton.tap();
      await expect.poll(recorded).toMatchObject([{ lines: [{ quantity: '10', agreedPrice: '777' }] }]);
    });
  }

  test('the price of one item is over: the page names the item, and nothing is ordered', async ({ page, purchases }) => {
    const { meat, eggs } = await purchases.goods();
    const { pages, supplier, today, recorded } = await writeOrder(purchases, page, [[meat, '350'], [eggs, '12']]);
    await purchases.agree(supplier, meat, '340', { validFrom: dayAfter(today, -1), validTo: dayAfter(today, -1) });

    await pages.lookAgain();
    await expectNote(pages, named(meat), /нет|законч|больше не|не договор/i, /цен/i);
    await pages.mainButton.tap();
    await expectNote(pages, named(meat), /цен/i);
    await pages.expectNoText(FOREIGN_WORDS);
    expect(await recorded()).toEqual([]);
  });
});

test.describe('what a new agreed price really changes', () => {
  const COMES_BACK = /не верн|не возвра|не начнёт|не вступ/i;
  const REPLACES = /(?<!не )замен/i;

  async function writePrice(purchases: Purchases, page: Page, supplier: Named, item: Named, price: string, validFrom: string, validTo = '') {
    const pages = pagesOf(purchases, page);
    await pages.openPurchases('purchases/price');
    await pages.choose(WHO, OLGA);
    await pages.choose(SUPPLIER, supplier.name);
    await pages.choose(ITEM, item.name);
    await pages.price().fill(price);
    await pages.validFrom.fill(validFrom);
    await pages.validTo.fill(validTo);
    await pages.validTo.blur();
    return pages;
  }

  test('with a last day the earlier price does not come back: told before sending, and afterwards that nothing is in force today', async ({ page, purchases }) => {
    const [supplier, { oil }, today] = [purchases.supplier(), await purchases.goods(), await purchases.api.today()];
    await purchases.agree(supplier, oil, '200');
    const lastDay = dayAfter(today, -10);

    const pages = await writePrice(purchases, page, supplier, oil, '150', dayAfter(today, -20), lastDay);
    const either = new RegExp(`${shownDay(lastDay).source}|${shownDay(dayAfter(lastDay, 1)).source}`, 'i');
    await expectNote(pages, named(oil), shownPrice('200', 'l'), either, COMES_BACK);
    await pages.mainButton.tap();

    await pages.expectText(/записан|сохранен|сохранён/i);
    const nothing = [/(нет|не)[^.]{0,60}(цен|договор)|(цен|договор)[^.]{0,60}(нет|не )/i, /(нельзя|не)[^.]{0,20}заказ|заказ[^.]{0,20}(нельзя|не)/i];
    await pages.waitForBlock([named(oil), /сегодня|сейчас/i, ...nothing]);
    await pages.expectNoText(FOREIGN_WORDS);
  });

  test('nothing is told about a gap if the next price begins right after the last day', async ({ page, purchases }) => {
    const [supplier, { oil }, today] = [purchases.supplier(), await purchases.goods(), await purchases.api.today()];
    await purchases.agree(supplier, oil, '200');
    await purchases.agree(supplier, oil, '230', { validFrom: dayAfter(today, 6) });

    const pages = await writePrice(purchases, page, supplier, oil, '150', today, dayAfter(today, 4));
    await expectNote(pages, named(oil), COMES_BACK);
    await pages.validTo.fill(dayAfter(today, 5));
    await pages.validTo.blur();
    await expect.poll(() => pages.text()).not.toMatch(COMES_BACK);
  });

  test('a price that begins later stays in force: told before sending, and afterwards which one is in force today', async ({ page, purchases }) => {
    const [supplier, { meat }, today] = [purchases.supplier(), await purchases.goods(), await purchases.api.today()];
    const firstDay = dayAfter(today, -6);
    await purchases.agree(supplier, meat, '300', { validFrom: firstDay });

    const pages = await writePrice(purchases, page, supplier, meat, '100', dayAfter(today, -25));
    await expectNote(pages, named(meat), shownPrice('300'), shownDay(firstDay), /остан|не замен|по-прежнему/i);
    await pages.expectNoText(REPLACES);
    await pages.mainButton.tap();

    await pages.expectText(/записан|сохранен|сохранён/i);
    const recorded = await pages.waitForBlock([/сегодня|сейчас/i, shownPrice('300')]);
    expect(recorded.text, 'the new one is in force nowhere now').not.toMatch(/(сегодня|сейчас)[^.]{0,30}100 ₽/i);
  });

  test('an ordinary new price takes the place of the old one, and the page says that and nothing worse', async ({ page, purchases }) => {
    const [supplier, { meat }, today] = [purchases.supplier(), await purchases.goods(), await purchases.api.today()];
    await purchases.agree(supplier, meat, '300');

    const pages = await writePrice(purchases, page, supplier, meat, '310', today);
    await pages.expectText(REPLACES);
    await pages.expectNoText(COMES_BACK);
    await pages.mainButton.tap();
    await pages.waitForBlock([/сегодня|сейчас/i, shownPrice('310')]);
  });

  for (const [when, isLeft] of [['the field is left first', true], ['the button is pressed right away', false]] as const) {
    test(`half a last day is a mistake and not a price without an end: ${when}`, async ({ page, pageLine, purchases }) => {
      const [supplier, { meat }, today] = [purchases.supplier(), await purchases.goods(), await purchases.api.today()];
      const pages = await writePrice(purchases, page, supplier, meat, '310', today);
      const calm = await pages.textsNear(pages.validTo);
      const message = async () => (await pages.textsNear(pages.validTo)).filter((text) => !calm.includes(text)).join(' ');

      await pages.validTo.focus();
      // Only the first part: a day or a month, as the browser likes it.
      await page.keyboard.type('05');
      expect(await pages.validTo.evaluate((field: HTMLInputElement) => [field.value, field.validity.badInput]), 'to a program the field looks empty').toEqual(['', true]);
      if (isLeft) await pages.validTo.blur();
      if (isLeft) await expect.poll(message).toMatch(/[а-яё]{3,}/i);
      await pages.mainButton.tap();

      await expect.poll(async () => (pageLine.sent.length > 0 ? 'a price without an end is sent' : await message()), 'a message next to the last day').toMatch(/^[А-ЯЁ]/);
      expect(pageLine.sent).toEqual([]);
    });
  }
});

test('somebody else receives the order while the form is open: told with who and when, and it takes one more press', async ({ page, pageLine, purchases, stock }) => {
  const { meat } = await purchases.goods();
  const deal = await purchases.deal([[meat, '10', '350']]);
  const pages = pagesOf(purchases, page);
  await pages.openPurchases();
  await pages.receiveOrder(deal.supplier);
  await pages.choose(WHO, ANNA);
  await pages.quantity().fill('10');
  await pages.price().fill('350');
  const receipt = await deal.receive([[meat, '10', '350']], 1, await stock.user(PETR));
  const time = await page.evaluate((at) => new Date(at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }), receipt.happenedAt);
  const notice = [new RegExp(PETR), new RegExp(time), /уже/i, /заказ/i];
  // The list of people is on the page too, but no time stands in it.
  await pages.waitForBlock(notice, PAGE_UPDATE_TIMEOUT_MS);
  expect(await pages.chosenOrder(), 'the name of the order has no empty end').not.toMatch(/[:,]\s*$/);

  await pages.mainButton.tap();
  const words = page.getByText(new RegExp(`${PETR}.*${time}|${time}.*${PETR}`)).last();
  await expect(words, 'the first press leads to it').toBeInViewport();
  expect(pageLine.sent, 'and sends nothing').toEqual([]);

  await pages.mainButton.tap();
  await expect.poll(async () => (await deal.shown()).receipts.length, 'a second delivery is possible all the same').toBe(2);
});
