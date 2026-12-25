import type { Page } from '@playwright/test';

import { DATABASE_DOWN, LOADING, SERVER_SILENT } from '../../support/app-page.js';
import type { PageLine } from '../../support/page-line.js';
import {
  findSmallButtons,
  measureTextContrast,
  measureWidth,
  MIN_BUTTON_SIZE,
  MIN_CONTRAST,
  PHONE_WIDTH,
} from '../../support/readability.js';
import type { AuditEntry, StockRow } from '../../support/stock-api.js';
import { HEADINGS, ITEM, shownAverage, shownMoney, shownQuantity, type StockAddress, StockPages, WAREHOUSE, WHO } from '../../support/stock-pages.js';
import { expect, type StockSystem, test } from '../../support/stock-system.js';
import { ADVICE, PAGE_UPDATE_TIMEOUT_MS } from '../../support/status-page.js';

/** Every state of every page (S50) and how it looks (S51). The answers of the server are put together here. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const ADDRESSES: readonly StockAddress[] = ['stock', 'stock/receipt', 'stock/opening', 'journal'];
const NO_TROUBLE = /не отвечает|недоступн|ошибк/i;
const COLOR_SCHEMES = ['light', 'dark'] as const;

const WAREHOUSE_ID = '019b7000-0000-7000-8000-000000000401';
const USER = { id: '01990000-0000-7000-8000-000000000001', name: 'Анна Волкова', position: 'управляющий' };
const LONG_NAME = 'Филе куриное охлаждённое без кожи, подложка, фермерское хозяйство «Приозёрское»';
const LISTS = {
  '/api/users': { users: [USER] },
  '/api/warehouses': { warehouses: [{ id: WAREHOUSE_ID, name: 'Склад пиццы на Речной', venueName: 'Пицца на Речной' }] },
  '/api/stock-items': {
    stockItems: [
      { id: '01990000-0000-7000-8000-000000000011', name: 'Куриное филе', unit: 'kg', kind: 'goods' },
      { id: '01990000-0000-7000-8000-000000000012', name: LONG_NAME, unit: 'kg', kind: 'goods' },
    ],
  },
};
const NO_LISTS = {
  '/api/users': { users: [] },
  '/api/warehouses': { warehouses: [] },
  '/api/stock-items': { stockItems: [] },
};

const STOCK = '/api/warehouses/*';
/** Since ticket 07 the server tells goods and preparations apart. */
const GOODS = { kind: 'goods' };
const CHICKEN: StockRow = {
  stockItemId: '01990000-0000-7000-8000-000000000011',
  name: 'Куриное филе',
  unit: 'kg',
  quantity: '14.5',
  cost: '5120',
  averagePrice: '353.10',
};
/** Exactly half a kopeck in the cost, and a number that floating point cannot hold. */
const CREAM: StockRow = {
  stockItemId: '01990000-0000-7000-8000-000000000013',
  name: 'Сливки 33%',
  unit: 'l',
  quantity: '0.375',
  cost: '100.005',
  averagePrice: '266.68',
};
const EGG: StockRow = {
  stockItemId: '01990000-0000-7000-8000-000000000014',
  name: 'Яйцо',
  unit: 'piece',
  quantity: '1200',
  cost: '15000.5',
  averagePrice: '12.50',
};
const LARGE: StockRow = {
  stockItemId: '01990000-0000-7000-8000-000000000012',
  name: LONG_NAME,
  unit: 'kg',
  quantity: '999999.999',
  cost: '9999999980000.00001',
  averagePrice: '9999999.99',
};

function entry(number: number, changes: Partial<AuditEntry> = {}): AuditEntry {
  return {
    id: `01990000-0000-7000-8000-0000000001${number}`,
    at: `2026-12-24T09:${number}:00.000Z`,
    userName: USER.name,
    action: 'goods_receipt_recorded',
    documentId: `01990000-0000-7000-8000-0000000002${number}`,
    happenedAt: `2026-12-24T09:${number}:00.000Z`,
    warehouseName: 'Склад пиццы на Речной',
    lines: [{ name: 'Куриное филе', unit: 'kg', quantity: '9.5', price: '360' }],
    ...changes,
  };
}
const ENTRIES = [
  entry(42, { lines: [{ name: LONG_NAME, unit: 'kg', quantity: '999999.999', price: '9999999.99' }] }),
  entry(17, { userName: 'Константин Константинопольский', action: 'stocktake_recorded' }),
];

const FULL = { ...LISTS, [STOCK]: { items: [CHICKEN, CREAM, LARGE, EGG].map((row) => ({ ...row, ...GOODS })) }, '/api/audit-log': { entries: ENTRIES } };
const EMPTY = { ...LISTS, [STOCK]: { items: [] }, '/api/audit-log': { entries: [] } };
const WITHOUT_GROUP = { ...NO_LISTS, [STOCK]: { items: [] }, '/api/audit-log': { entries: [] } };

function pagesOf(stock: StockSystem, page: Page): StockPages {
  return new StockPages(page, stock.system.webUrl);
}

/** The page shows its usual content. */
async function expectContent(pages: StockPages, address: StockAddress): Promise<void> {
  if (address === 'stock') await pages.waitForBlock([/Куриное филе/, shownQuantity('14.5')], PAGE_UPDATE_TIMEOUT_MS);
  else if (address === 'journal') await pages.waitForBlock([/Константинопольский/, shownQuantity('9.5')], PAGE_UPDATE_TIMEOUT_MS);
  else await expect(pages.mainButton).toBeVisible({ timeout: PAGE_UPDATE_TIMEOUT_MS });
}

test.describe('states', () => {
  for (const address of ADDRESSES) {
    test(`/${address}: says that it is loading, and then shows what has come`, async ({ page, pageLine, stock }) => {
      pageLine.answerWith(FULL);
      const release = pageLine.hold();
      const pages = pagesOf(stock, page);
      await pages.open(address);
      await pages.expectText(LOADING);
      const loading = await pages.text();
      expect(loading).not.toMatch(NO_TROUBLE);
      expect(loading, 'nobody knows yet whether there is anything').not.toMatch(/пока нет|пусто|group:create/i);

      release();
      await expectContent(pages, address);
      await pages.expectNoText(/загружа/i);
      await pages.expectNoText(NO_TROUBLE);
    });

    for (const [trouble, text] of [
      ['server silent', SERVER_SILENT],
      ['proxy answers', SERVER_SILENT],
      ['database down', DATABASE_DOWN],
    ] as const) {
      test(`/${address}: ${trouble}, the page says so, gives advice and recovers`, async ({ page, pageLine, stock }) => {
        pageLine.answerWith(FULL);
        pageLine.breakFor('questions', trouble);
        const pages = pagesOf(stock, page);
        await pages.open(address);
        await pages.expectText(text);
        expect(await pages.text()).toMatch(ADVICE);
        await pages.expectNoText(/пока нет|пусто|group:create/i);

        pageLine.repair();
        // Either the page asks again by itself or it has a button for it.
        const again = pages.main.getByRole('button', { name: /повтор|обнов|ещё раз/i });
        if (await again.isVisible()) await again.click();
        await expectContent(pages, address);
        await pages.expectNoText(text);
      });
    }
  }

  for (const address of ['stock', 'stock/receipt', 'stock/opening'] as const) {
    test(`/${address}: without a group the page names the command that creates it`, async ({ page, pageLine, stock }) => {
      pageLine.answerWith(WITHOUT_GROUP);
      const pages = pagesOf(stock, page);
      await pages.open(address);

      await pages.expectText(/pnpm group:create M/);
      await pages.expectNoText(NO_TROUBLE);
      await expect(pages.quantity()).toHaveCount(0);
    });
  }

  test('an empty warehouse: what to do first, and both ways to do it', async ({ page, pageLine, stock }) => {
    pageLine.answerWith(EMPTY);
    const pages = pagesOf(stock, page);
    await pages.open('stock');

    await pages.expectText(/начальн[а-яё]+ остат/i);
    await expect(pages.action(/принять товар/i).first()).toBeVisible();
    await expect(pages.action(/ввести начальный остаток/i).first()).toBeVisible();
    expect(await pages.text(), 'an instruction').toMatch(ADVICE);
    await pages.expectNoText(NO_TROUBLE);
    await pages.expectNoText(/₽/);
  });

  test('an empty journal says that there is nothing yet', async ({ page, pageLine, stock }) => {
    pageLine.answerWith(EMPTY);
    const pages = pagesOf(stock, page);
    await pages.open('journal');

    await pages.expectText(/пока|ещё|появ[ия]тся|пуст/i);
    await pages.expectNoText(NO_TROUBLE);
    await pages.expectNoText(LOADING);
  });
});

test('numbers are written the Russian way: a comma, spaces between thousands, kopecks only where they belong', async ({
  page,
  pageLine,
  stock,
}) => {
  pageLine.answerWith(FULL);
  const pages = pagesOf(stock, page);
  await pages.open('stock');

  await pages.waitForBlock([/Куриное филе/, shownQuantity('14.5'), shownAverage('353.10'), shownMoney('5120')]);
  await pages.waitForBlock([/Сливки 33%/, shownQuantity('0.375', 'l'), shownAverage('266.68', 'l'), shownMoney('100.01')]);
  await pages.waitForBlock([/Яйцо/, shownQuantity('1200', 'piece'), shownAverage('12.50', 'piece'), shownMoney('15000.50')]);
  const large = [shownQuantity('999999.999'), shownAverage('9999999.99'), shownMoney('9999999980000')];
  await pages.waitForBlock([/Приозёрское/, ...large]);
  await pages.expectNoText(/5 120,00|\d\.\d|\bkg\b|piece/);
});

test.describe('addresses', () => {
  test('the navigation leads to «Склад» and «Журнал» and marks the current page', async ({ page, pageLine, stock }) => {
    pageLine.answerWith(FULL);
    const pages = pagesOf(stock, page);
    await pages.open('stock');
    await pages.goTo('journal');
    await expect(page).toHaveURL(`${stock.system.webUrl}journal`);
    await pages.goTo('stock');
    await expect(page).toHaveURL(`${stock.system.webUrl}stock`);
    await page.goBack();
    await expect(pages.heading('journal')).toBeVisible();

    for (const name of ['Склад', 'Журнал', 'Смены', 'Состояние системы']) {
      await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
    }
  });
});

test.describe('S51: phone, contrast and themes', () => {
  test.use({
    viewport: { width: PHONE_WIDTH, height: 740 },
    isMobile: true,
    hasTouch: true,
    contextOptions: { reducedMotion: 'reduce' },
  });

  interface View {
    readonly address: StockAddress;
    readonly prepare: (line: PageLine) => unknown;
    /** What a person does before looking. */
    readonly act?: (pages: StockPages, line: PageLine) => Promise<void>;
    readonly landmark: RegExp;
  }

  async function fill(pages: StockPages): Promise<void> {
    await pages.choose(WHO, USER.name);
    await pages.choose(WAREHOUSE, 'Склад пиццы на Речной');
    await pages.fillLine({ item: LONG_NAME, quantity: '999999,999', price: '9999999,99' });
  }
  async function send(pages: StockPages): Promise<void> {
    await fill(pages);
    await pages.mainButton.tap();
  }
  const recorded = { id: '01990000-0000-7000-8000-000000000099', items: [{ ...LARGE, ...GOODS }] };
  const full = (line: PageLine) => line.answerWith(FULL);
  const empty = (line: PageLine) => line.answerWith(EMPTY);

  const views: Record<string, View> = {
    'the stock': { address: 'stock', prepare: full, landmark: /353,10 ₽/ },
    'an empty warehouse': { address: 'stock', prepare: empty, landmark: /начальн/i },
    'no group': { address: 'stock', prepare: (line) => line.answerWith(WITHOUT_GROUP), landmark: /group:create/ },
    'the stock without a server': {
      address: 'stock',
      prepare: (line) => line.breakFor('questions', 'server silent'),
      landmark: SERVER_SILENT,
    },
    'the stock without a database': {
      address: 'stock',
      prepare: (line) => line.breakFor('questions', 'database down'),
      landmark: DATABASE_DOWN,
    },
    'the stock on its way': { address: 'stock', prepare: (line) => line.hold(), landmark: LOADING },
    'a receipt with large numbers and two lines': {
      address: 'stock/receipt',
      prepare: full,
      act: async (pages) => {
        await fill(pages);
        await pages.addLine();
        await pages.fillLine({ item: 'Куриное филе', quantity: '9,5', price: '360' }, 1);
      },
      landmark: shownMoney('9999999983420'),
    },
    'a receipt full of mistakes': {
      address: 'stock/receipt',
      prepare: full,
      act: async (pages) => {
        await pages.quantity().fill('9,5005');
        await pages.price().fill('-1');
        if (await pages.mainButton.isEnabled()) await pages.mainButton.tap();
      },
      landmark: new RegExp(HEADINGS['stock/receipt']),
    },
    'a recorded receipt': {
      address: 'stock/receipt',
      prepare: (line) => line.answerWith({ ...FULL, '/api/goods-receipts': recorded }),
      act: send,
      landmark: /стало/i,
    },
    'a receipt without an answer': {
      address: 'stock/receipt',
      prepare: full,
      act: async (pages, line) => {
        line.breakFor('documents', 'server silent');
        await send(pages);
      },
      landmark: /не отвечает|нет ответа|нет связи/i,
    },
    'a receipt without a database': {
      address: 'stock/receipt',
      prepare: (line) => line.breakFor('questions', 'database down'),
      landmark: DATABASE_DOWN,
    },
    'an opening balance': {
      address: 'stock/opening',
      prepare: full,
      act: async (pages) => {
        await fill(pages);
        await expect(pages.choice(ITEM)).toBeVisible();
      },
      landmark: shownMoney('9999999980000'),
    },
    'the journal': { address: 'journal', prepare: full, landmark: /Константинопольский/ },
    'an empty journal': { address: 'journal', prepare: empty, landmark: /журнал.*(пока|ещё|появ|пуст)/i },
    'the journal without a server': {
      address: 'journal',
      prepare: (line) => line.breakFor('questions', 'server silent'),
      landmark: SERVER_SILENT,
    },
  };

  for (const [name, { address, prepare, act, landmark }] of Object.entries(views)) {
    test(`readable at ${PHONE_WIDTH} px in both themes: ${name}`, async ({ page, pageLine, stock }) => {
      prepare(pageLine);
      const pages = pagesOf(stock, page);
      await pages.open(address);
      await act?.(pages, pageLine);
      await pages.expectText(landmark);

      const width = await measureWidth(page);
      expect.soft(width.viewportWidth, 'the page must use the width of the phone').toBe(PHONE_WIDTH);
      expect.soft(width.contentWidth, 'no horizontal scroll').toBeLessThanOrEqual(PHONE_WIDTH);
      expect.soft(width.cutTexts, 'no text outside of the screen').toEqual([]);
      expect.soft(await findSmallButtons(page), 'buttons smaller than 44x44').toEqual([]);
      if (address === 'stock' && landmark.test('353,10 ₽')) {
        for (const action of [/принять товар/i, /ввести начальный остаток/i]) {
          const box = await pages.action(action).first().boundingBox();
          expect.soft(box?.height, 'also if it is a link').toBeGreaterThanOrEqual(MIN_BUTTON_SIZE);
        }
      }
      for (const colorScheme of COLOR_SCHEMES) {
        await page.emulateMedia({ colorScheme });
        const contrasts = await measureTextContrast(page);
        expect.soft(contrasts.length, 'the page has text to measure').toBeGreaterThan(0);
        const low = contrasts.filter(({ ratio }) => ratio < MIN_CONTRAST);
        expect.soft(low, `text with low contrast in the ${colorScheme} theme`).toEqual([]);
        await test.info().attach(`${name}, ${colorScheme}`, {
          body: await page.screenshot({ fullPage: true }),
          contentType: 'image/png',
        });
      }
    });
  }
});
