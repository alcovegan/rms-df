import type { Page } from '@playwright/test';

import { DATABASE_DOWN, LOADING, SERVER_SILENT } from '../../support/app-page.js';
import { named } from '../../support/kitchen-pages.js';
import type { PageLine } from '../../support/page-line.js';
import {
  AGREED_ORDER,
  FULL,
  LISTS,
  LONG_ITEM,
  LONG_SUPPLIER,
  NOTHING_ORDERED,
  OFF_RECEIPT,
  SILENT_SUPPLIER,
  SMALL_SUPPLIER,
  WAITING_ORDER,
  WAREHOUSE_NAME,
  WITHOUT_GROUP,
  WITHOUT_SUPPLIERS,
} from '../../support/prepared-purchases.js';
import {
  AS_AGREED,
  FOREIGN_WORDS,
  NOT_COME,
  NOT_ORDERED,
  OFF_AGREEMENT,
  ORDER,
  type PurchaseAddress,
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
} from '../../support/purchase-pages.js';
import { expect, test } from '../../support/purchases-system.js';
import { findSmallButtons, measureTextContrast, measureWidth, MIN_BUTTON_SIZE, MIN_CONTRAST, PHONE_WIDTH } from '../../support/readability.js';
import { ADVICE, PAGE_UPDATE_TIMEOUT_MS } from '../../support/status-page.js';
import { ITEM, shownMoney, shownQuantity, WAREHOUSE, WHO } from '../../support/stock-pages.js';
import type { StockSystem } from '../../support/stock-system.js';

/** Every state of every new page (S50) and how it looks (S51). The answers of the server are put together here. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const NO_TROUBLE = /не отвечает|недоступн|ошибк/i;
const NOTHING_YET = /пока нет|пусто|group:create/i;
const COLOR_SCHEMES = ['light', 'dark'] as const;
const ADDRESSES: readonly PurchaseAddress[] = ['purchases', 'purchases/order', 'purchases/price'];
const TROUBLES = [
  ['server silent', SERVER_SILENT],
  ['proxy answers', SERVER_SILENT],
  ['database down', DATABASE_DOWN],
] as const;
const USER_NAME = LISTS['/api/users'].users[0]?.name ?? '';

function pagesOf(stock: StockSystem, page: Page): PurchasePages {
  return new PurchasePages(page, stock.system.webUrl);
}

/** The page shows its usual content. */
async function expectContent(pages: PurchasePages, address: PurchaseAddress): Promise<void> {
  if (address === 'purchases') await pages.waitForBlock([named({ name: SMALL_SUPPLIER }), AS_AGREED], PAGE_UPDATE_TIMEOUT_MS);
  else await expect(pages.mainButton).toBeVisible({ timeout: PAGE_UPDATE_TIMEOUT_MS });
}

test.describe('states', () => {
  for (const address of ADDRESSES) {
    test(`/${address}: says that it is loading, and then shows what has come`, async ({ page, pageLine, stock }) => {
      pageLine.answerWith(FULL);
      const release = pageLine.hold();
      const pages = pagesOf(stock, page);
      await pages.openPurchases(address);
      await pages.expectText(LOADING);
      const loading = await pages.text();
      expect(loading).not.toMatch(NO_TROUBLE);
      expect(loading, 'nobody knows yet whether there is anything').not.toMatch(NOTHING_YET);

      release();
      await expectContent(pages, address);
      await pages.expectNoText(/загружа/i);
      await pages.expectNoText(NO_TROUBLE);
    });

    for (const [trouble, text] of TROUBLES) {
      test(`/${address}: ${trouble}, the page says so, gives advice and recovers`, async ({ page, pageLine, stock }) => {
        pageLine.answerWith(FULL);
        pageLine.breakFor('questions', trouble);
        const pages = pagesOf(stock, page);
        await pages.openPurchases(address);
        await pages.expectText(text);
        expect(await pages.text()).toMatch(ADVICE);
        await pages.expectNoText(NOTHING_YET);

        pageLine.repair();
        // Either the page asks again by itself or it has a button for it.
        const again = pages.main.getByRole('button', { name: /^(повторить|обновить|ещё раз)/i });
        if (await again.isVisible()) await again.click();
        await expectContent(pages, address);
        await pages.expectNoText(text);
      });
    }

    for (const [what, answers] of Object.entries({ 'without a group': WITHOUT_GROUP, 'without suppliers': WITHOUT_SUPPLIERS })) {
      test(`/${address}: ${what} the page names the command that brings them`, async ({ page, pageLine, stock }) => {
        pageLine.answerWith(answers);
        const pages = pagesOf(stock, page);
        await pages.openPurchases(address);

        await pages.expectText(/pnpm group:create M/);
        await pages.expectNoText(NO_TROUBLE);
        await expect(pages.quantity().or(pages.price())).toHaveCount(0);
      });
    }
  }
});

test('all differences of an order are told in words, item by item, and every order stands in its part', async ({ page, pageLine, stock }) => {
  pageLine.answerWith(FULL);
  const pages = pagesOf(stock, page);
  await pages.openPurchases();
  const supplier = named({ name: LONG_SUPPLIER });

  await pages.waitForBlock([supplier, named({ name: LONG_ITEM }), shownQuantity('999999.999'), shownPrice('9999999.98')]);
  const meat = await pages.waitForBlock([named({ name: LONG_ITEM }), shownLess('0.5'), shownDearer('10'), shownInTotal('95')]);
  expect(meat.text, 'only this item').not.toMatch(/Яйцо|Масло/);
  const eggs = await pages.waitForBlock([/Яйцо/, shownMore('200', 'piece'), shownCheaper('0.5', 'piece'), shownDearer('2', 'piece')]);
  expect(eggs.text, 'only this item').not.toMatch(/Масло|Мука/);
  await pages.waitForBlock([/Масло оливковое/, NOT_COME]);
  await pages.waitForBlock([/Мука/, NOT_ORDERED, shownQuantity('25')]);
  const agreed = await pages.waitForBlock([named({ name: SMALL_SUPPLIER }), AS_AGREED]);
  expect(agreed.text).not.toMatch(/меньше|больше|дороже|дешевле|не привезли/i);

  await pages.expectPart(shownLess('0.5'), RECEIVED);
  await pages.expectPart(AS_AGREED, RECEIVED);
  await pages.expectPart(shownQuantity('2.125'), OFF_AGREEMENT);
  await pages.expectPart(shownQuantity('999999.999'), WAITING);
  await pages.waitForBlock([shownQuantity('2.125'), shownPrice('400'), /Томаты/, shownPrice('250.5'), named({ name: WAREHOUSE_NAME })]);
  await pages.expectNoText(FOREIGN_WORDS);
  await pages.expectNoText(/\d\.\d|\bkg\b|piece/);
});

test('less than a kopeck is not nothing', async ({ page, pageLine, stock }) => {
  const line = { ...AGREED_ORDER.lines[0], quantity: '0.1', received: '0.1', prices: [{ price: '45.51', quantity: '0.1', priceDifference: '0.01' }], overpaid: '0.001' };
  pageLine.answerWith({ ...FULL, '/api/purchase-orders': { orders: [{ ...AGREED_ORDER, lines: [line], overpaid: '0.001' }] } });
  const pages = pagesOf(stock, page);
  await pages.openPurchases();

  await pages.waitForBlock([named({ name: SMALL_SUPPLIER }), shownDearer('0.01')]);
  await pages.expectNoText(/всего[^\d]{0,12}0(,00)? ₽/i);
  await pages.expectNoText(AS_AGREED);
});

test('the sum of an order is about what has come, and less than a kopeck of it is not worth a sentence', async ({ page, pageLine, stock }) => {
  const [flour] = AGREED_ORDER.lines;
  if (!flour) throw new Error('The order has a line');
  const little = { ...flour, quantity: '1', received: '0.001', quantityDifference: '-0.999', prices: [{ price: '45.51', quantity: '0.001', priceDifference: '0.01' }], overpaid: '0.00001' };
  const orderOfTwo = { ...AGREED_ORDER, lines: [little, { ...little, stockItemId: WAITING_ORDER.lines[1]?.stockItemId, name: 'Сахар' }], overpaid: '0.00002' };
  pageLine.answerWith({ ...FULL, '/api/purchase-orders': { orders: [orderOfTwo] } });
  const pages = pagesOf(stock, page);
  await pages.openPurchases();
  await pages.waitForBlock([/Сахар/, shownDearer('0.01')]);
  await pages.expectNoText(/копейку (больше|меньше)|копейку[^.]{0,20}договорн/i);

  // Here a part has not come at all.
  pageLine.answerWith(FULL);
  await pages.openPurchases();
  await pages.expectText(/(?<![\d,.])5 ₽ меньше[^.]{0,20}договорн/i);
  await pages.expectNoText(/(весь|всего) заказ/i);
});

test('the journal tells the new entries in words, and says nothing about agreements where nobody was asked', async ({ page, pageLine, stock }) => {
  pageLine.answerWith(FULL);
  const pages = pagesOf(stock, page);
  await pages.open('journal');
  const supplier = named({ name: LONG_SUPPLIER });

  await pages.waitForBlock([/при[её]м/i, shownQuantity('9.5'), OFF_AGREEMENT]);
  const ordered = await pages.waitForBlock([/при[её]м/i, supplier, shownQuantity('7.5')]);
  expect(ordered.text).not.toMatch(OFF_AGREEMENT);
  const old = await pages.waitForBlock([/при[её]м/i, /Мука/, shownQuantity('25')]);
  expect(old.text, 'from before').not.toMatch(/договор|заказ|поставщик/i);
  await pages.waitForBlock([/заказ/i, supplier, named({ name: WAREHOUSE_NAME }), shownQuantity('10'), shownPrice('350.5'), shownQuantity('30', 'piece'), shownPrice('12', 'piece')]);
  const limited = await pages.waitForBlock([/договор/i, supplier, named({ name: LONG_ITEM }), shownPrice('351.5'), /1 февр|01\.02/i, /30 нояб|30\.11/i]);
  expect(limited.text, 'an agreement belongs to no warehouse').not.toMatch(named({ name: WAREHOUSE_NAME }));
  await pages.waitForBlock([/договор/i, named({ name: SMALL_SUPPLIER }), shownPrice('45.5'), /1 март|01\.03/i]);
  await pages.expectNoText(FOREIGN_WORDS);
  await expect(pages.correctionLink(OFF_RECEIPT.documentId)).toBeVisible();
});

test.describe('S51: phone, contrast and themes', () => {
  test.use({
    viewport: { width: PHONE_WIDTH, height: 740 },
    isMobile: true,
    hasTouch: true,
    contextOptions: { reducedMotion: 'reduce' },
  });

  interface View {
    readonly address: PurchaseAddress | 'stock' | 'stock/receipt' | 'journal';
    readonly answers?: Readonly<Record<string, unknown>>;
    readonly prepare?: (line: PageLine) => unknown;
    /** What a person does before looking. */
    readonly act?: (pages: PurchasePages, line: PageLine) => Promise<void>;
    readonly landmark: RegExp;
  }

  const order = async (pages: PurchasePages) => {
    await pages.choose(WHO, USER_NAME);
    await pages.choose(WAREHOUSE, WAREHOUSE_NAME);
    await pages.choose(SUPPLIER, LONG_SUPPLIER);
    await pages.fillOrderLine({ name: LONG_ITEM }, '999999,999');
    await pages.addLine();
    await pages.fillOrderLine({ name: 'Яйцо' }, '30', 1);
  };
  const agree = async (pages: PurchasePages) => {
    await pages.choose(WHO, USER_NAME);
    await pages.choose(SUPPLIER, LONG_SUPPLIER);
    await pages.choose(ITEM, LONG_ITEM);
    await pages.price().fill('9999999,99');
  };
  const receive = async (pages: PurchasePages) => {
    await pages.choose(WHO, USER_NAME);
    await pages.choose(WAREHOUSE, WAREHOUSE_NAME);
    await pages.choose(ORDER, LONG_SUPPLIER);
    await pages.waitForBlock([shownOrdered('999999.999')]);
  };
  const press = async (pages: PurchasePages) => {
    if (await pages.mainButton.isEnabled()) await pages.mainButton.tap();
  };
  const refused = (error: string, fill: (pages: PurchasePages) => Promise<void>) => async (pages: PurchasePages, line: PageLine) => {
    await fill(pages);
    line.refuseWith(409, { error });
    await press(pages);
  };

  const views: Record<string, View> = {
    'purchases with every difference': { address: 'purchases', landmark: AS_AGREED },
    'no purchases yet': { address: 'purchases', answers: NOTHING_ORDERED, landmark: ADVICE },
    'purchases without suppliers': { address: 'purchases', answers: WITHOUT_SUPPLIERS, landmark: /group:create/ },
    'purchases on their way': { address: 'purchases', prepare: (line) => line.hold(), landmark: LOADING },
    'purchases without a server': { address: 'purchases', prepare: (line) => line.breakFor('questions', 'server silent'), landmark: SERVER_SILENT },
    'purchases without a database': { address: 'purchases', prepare: (line) => line.breakFor('questions', 'database down'), landmark: DATABASE_DOWN },
    'an order with large numbers': { address: 'purchases/order', act: order, landmark: shownMoney('9999999970360') },
    'an order full of mistakes': {
      address: 'purchases/order',
      act: async (pages) => {
        await pages.choose(SUPPLIER, LONG_SUPPLIER);
        await pages.quantity().fill('9,5005');
        await press(pages);
      },
      landmark: /знак|запят|выберите/i,
    },
    'a supplier without prices': { address: 'purchases/order', act: (pages) => pages.choose(SUPPLIER, SILENT_SUPPLIER), landmark: /цен/i },
    'a recorded order': {
      address: 'purchases/order',
      answers: { 'POST /api/purchase-orders': { id: WAITING_ORDER.id } },
      act: async (pages) => {
        await order(pages);
        await press(pages);
      },
      landmark: /не отправля|передайте|позвоните|сообщите/i,
    },
    'an order without an answer': {
      address: 'purchases/order',
      act: async (pages, line) => {
        await order(pages);
        line.breakFor('documents', 'server silent');
        await press(pages);
      },
      landmark: /не отвечает|нет ответа|нет связи/i,
    },
    'an order at a price that has changed': { address: 'purchases/order', act: refused('agreed_price_changed', order), landmark: /измени/i },
    'an agreed price': { address: 'purchases/price', act: agree, landmark: shownPrice('9999999.98') },
    'a price full of mistakes': {
      address: 'purchases/price',
      act: async (pages) => {
        await pages.price().fill('0');
        await pages.validFrom.fill('2026-12-25');
        await pages.validTo.fill('2026-12-01');
        await press(pages);
      },
      landmark: /выберите|раньше|больше нуля/i,
    },
    'a recorded price': {
      address: 'purchases/price',
      answers: { 'POST /api/agreed-prices': { id: AGREED_ORDER.id } },
      act: async (pages) => {
        await agree(pages);
        await press(pages);
      },
      landmark: /записан|сохранен|сохранён/i,
    },
    'a price under an id that is taken': { address: 'purchases/price', act: refused('recorded_differently', agree), landmark: /уже/i },
    'a receipt of an order': { address: 'stock/receipt', act: receive, landmark: shownOrdered('30', 'piece') },
    'a receipt with something missing and something new': {
      address: 'stock/receipt',
      act: async (pages) => {
        await receive(pages);
        await pages.removeLine(2);
        await pages.addLine();
        await pages.expectText(NOT_COME);
      },
      landmark: NOT_COME,
    },
    'a receipt without an order': { address: 'stock/receipt', landmark: OFF_AGREEMENT },
    'the stock with the way to the purchases': { address: 'stock', landmark: /закупки/i },
    'the journal with the new entries': { address: 'journal', landmark: shownPrice('351.5') },
  };

  for (const [name, { address, answers = {}, prepare, act, landmark }] of Object.entries(views)) {
    test(`readable at ${PHONE_WIDTH} px in both themes: ${name}`, async ({ page, pageLine, stock }) => {
      pageLine.answerWith({ ...FULL, ...answers });
      prepare?.(pageLine);
      const pages = pagesOf(stock, page);
      if (address === 'stock' || address === 'stock/receipt' || address === 'journal') await pages.open(address);
      else await pages.openPurchases(address);
      await act?.(pages, pageLine);
      await pages.expectText(landmark);

      const width = await measureWidth(page);
      expect.soft(width.viewportWidth, 'the page must use the width of the phone').toBe(PHONE_WIDTH);
      expect.soft(width.contentWidth, 'no horizontal scroll').toBeLessThanOrEqual(PHONE_WIDTH);
      expect.soft(width.cutTexts, 'no text outside of the screen').toEqual([]);
      expect.soft(await findSmallButtons(page), 'buttons smaller than 44x44').toEqual([]);
      const actions = address === 'purchases' ? [/^заказать/i, /договорная цена/i] : address === 'stock' ? [/закупки/i] : [];
      for (const action of actions) {
        const shown = pages.action(action).first();
        if ((await shown.count()) === 0) continue;
        expect.soft((await shown.boundingBox())?.height, 'also if it is a link').toBeGreaterThanOrEqual(MIN_BUTTON_SIZE);
      }
      for (const colorScheme of COLOR_SCHEMES) {
        await page.emulateMedia({ colorScheme });
        const contrasts = await measureTextContrast(page);
        expect.soft(contrasts.length, 'the page has text to measure').toBeGreaterThan(0);
        const low = contrasts.filter(({ ratio }) => ratio < MIN_CONTRAST);
        expect.soft(low, `text with low contrast in the ${colorScheme} theme`).toEqual([]);
        await test.info().attach(`${name}, ${colorScheme}`, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
      }
    });
  }
});

test('the navigation is as before, and the stock leads to the purchases', async ({ page, pageLine, stock }) => {
  pageLine.answerWith(FULL);
  const pages = pagesOf(stock, page);
  await pages.open('stock');
  const links = await page.locator('header').getByRole('link').allInnerTexts();
  expect(links.join(' '), 'there is no room for one more at 360 px').not.toMatch(/закупки/i);
  await pages.goToPurchases();
  await page.goBack();
  await expect(pages.heading('stock')).toBeVisible();
});
