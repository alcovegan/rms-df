import { setTimeout as sleep } from 'node:timers/promises';

import type { Page } from '@playwright/test';

import { SERVER_SILENT } from '../../support/app-page.js';
import { BookWatch, findFigures } from '../../support/book-watch.js';
import { COUNT_HEADING, CountPages, MISTYPED, SHORTAGE } from '../../support/count-pages.js';
import { take } from '../../support/kitchen-api.js';
import { named } from '../../support/kitchen-pages.js';
import { openPage } from '../../support/open-page.js';
import { PHONE_WIDTH } from '../../support/readability.js';
import type { Shop } from '../../support/sales-system.js';
import { documentLine, documentOf, type Named, type StockItem } from '../../support/stock-api.js';
import { counted, countOf, sheetAddress } from '../../support/stock-counts-api.js';
import { expect, test } from '../../support/stock-counts-system.js';
import { shownQuantity, WAREHOUSE, WHO } from '../../support/stock-pages.js';
import { ANNA } from '../../support/stock-system.js';

/**
 * The heart of the ticket: whoever counts is not told what the books say, neither by the page nor by any answer that the
 * page has got. The figures are such that they occur nowhere else.
 */
test.describe.configure({ mode: 'default', timeout: 90_000 });
test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true });

/** «Склад» asks every three seconds. A page that goes on asking after it was left is found out in this time. */
const LONGER_THAN_A_PAUSE_MS = 4_000;
const SILENT_SERVER_TIMEOUT_MS = 20_000;

/** 4.137 kg at 761.83 are 3151.69071, and 2.613 l at 547.29 are lacking for 1430.06877. Then an earlier count: 6.283 instead of 17.359. */
const FIGURES = ['4.137', '3151.69071', '761.83', '2.613', '1430.06877', '547.29', '913.57', '17.359', '6.283', '11.076', '979.89372'] as const;

interface Books {
  readonly plenty: StockItem;
  readonly lacking: StockItem;
  readonly empty: StockItem;
  readonly earlier: StockItem;
}

async function writeBooks(shop: Shop): Promise<Books> {
  const [plenty, lacking, empty, earlier] = [await shop.goods(), await shop.goods(), await shop.goods(), await shop.goods()];
  await shop.receive([[plenty, '4.137', '761.83'], [lacking, '1', '547.29'], [earlier, '17.359', '88.47']], 300);
  await shop.open([[empty, '0', '913.57']], 300);
  await shop.sell(shop.shift([shop.receipt(200, shop.line(await shop.dish([take(lacking, '3.613')]), '1'))]));
  await shop.count([[earlier, '6.283']], 100);
  return { plenty, lacking, empty, earlier };
}

test('from a click on «Склад» until the count is recorded no answer and no page tells what the books say', async ({ page, pageLine, shop, stock }) => {
  const { plenty, lacking, empty, earlier } = await writeBooks(shop);
  const pages = new CountPages(page, stock.system.webUrl);
  await pages.open('stock');
  await pages.choose(WAREHOUSE, shop.warehouse.name);
  await pages.waitForBlock([named(plenty), shownQuantity('4.137')]);
  expect(findFigures(await pages.text(), FIGURES), 'the search works: the stock shows all of it').toEqual(expect.arrayContaining(['4.137', '761.83', '2.613']));

  const watch = new BookWatch(page, FIGURES);
  // Nothing that the stock has asked for is still on its way.
  await page.waitForResponse((response) => response.url().endsWith(`${shop.warehouse.id}/stock`));
  await watch.start(COUNT_HEADING);
  await pages.startCount();
  await pages.begin(ANNA, shop.warehouse, plenty, lacking, empty, earlier);
  await pages.field(plenty).fill('3,2');
  // Whatever still has a question asks it now, and once more after its pause.
  await pages.lookAgain();
  await pages.field(lacking).fill('0');
  await sleep(LONGER_THAN_A_PAUSE_MS);
  await pages.field(earlier).fill('5');
  await pages.lookAgain();
  await expect(pages.fields).toHaveCount(4);

  await test.step('the count is sent, and nobody hears the answer', async () => {
    pageLine.breakFor('documents', 'answer lost');
    await pages.mainButton.tap();
    await pages.expectText(SERVER_SILENT, SILENT_SERVER_TIMEOUT_MS);
    await pages.lookAgain();
    await sleep(LONGER_THAN_A_PAUSE_MS);
    expect(pageLine.sent).toHaveLength(1);
  });
  await pages.expectNoText(MISTYPED);
  expect(await watch.answered(), 'the page has really asked what there is to be counted').toContain(sheetAddress(shop.warehouse));
  expect(await watch.leaks()).toEqual([]);

  watch.stop();
  pageLine.repair();
  await pages.mainButton.tap();
  await pages.expectText(SHORTAGE);
  expect(findFigures(await pages.text(), FIGURES), 'now it may be known').toContain('4.137');
});

/** Addresses whose answers have figures of the books. */
const ABOUT_BOOKS = /\/stock(\?|$)|\/audit-log|\/stock-counts|\/documents|\/shifts/;

test('the form is as blind after a result, after loading the page again and on the way back', async ({ page, pageLine, shop, stock }) => {
  const { plenty, lacking, empty, earlier } = await writeBooks(shop);
  const pages = new CountPages(page, stock.system.webUrl);
  await pages.open('stock');
  await pages.choose(WAREHOUSE, shop.warehouse.name);
  await pages.startCount();
  await pages.begin(ANNA, shop.warehouse, earlier);
  await pages.field(earlier).fill('6');
  await pages.mainButton.tap();
  await pages.expectText(shownQuantity('6.283'));

  // The books have not changed for the other items, and the page has just been told about this one: 6.283 and 6.
  const lookAt = async (what: string, open: () => Promise<void>): Promise<void> => {
    const watch = new BookWatch(page, FIGURES);
    await open();
    await watch.start(COUNT_HEADING);
    await pages.begin(ANNA, shop.warehouse, plenty, lacking, empty, earlier);
    await pages.lookAgain();
    await sleep(LONGER_THAN_A_PAUSE_MS);
    expect(await watch.leaks(), what).toEqual([]);
    watch.stop();
  };
  await lookAt('from the stock again', async () => {
    await pages.goTo('stock');
    await pages.waitForBlock([named(plenty), shownQuantity('4.137')]);
    await pages.startCount();
  });
  const askedBefore = pageLine.asked.length;
  await lookAt('by its address', () => pages.openCount());
  expect(pageLine.asked.slice(askedBefore).filter((address) => ABOUT_BOOKS.test(address)), 'also right when it is opened').toEqual([]);
  await lookAt('back from the stock', async () => {
    await pages.goTo('stock');
    await pages.waitForBlock([named(plenty), shownQuantity('4.137')]);
    await page.goBack();
    await expect(pages.countHeading).toBeVisible();
  });
});

test('every item looks the same, whatever the books say about it, and they stand by name', async ({ page, shop, stock }) => {
  const all = Object.values(await writeBooks(shop)) as StockItem[];
  const pages = new CountPages(page, stock.system.webUrl);
  await pages.openCount();
  await pages.begin(ANNA, shop.warehouse, ...all);

  const looks = await Promise.all(
    all.map(async (item) => {
      const { text } = await pages.waitForBlock([named(item), /кг(?![а-яё])/]);
      const look = await pages.field(item).evaluate((field) => {
        const { color, backgroundColor, borderColor, fontWeight } = getComputedStyle(field);
        return { color, backgroundColor, borderColor, fontWeight };
      });
      return { ...look, beside: text.replace(item.name, '') };
    }),
  );
  for (const look of looks) expect(look).toEqual(looks[0]);
  const tops = new Map(await Promise.all(all.map(async (item) => [item.name, (await pages.field(item).boundingBox())?.y ?? 0] as const)));
  const names = all.map(({ name }) => name);
  expect(names.toSorted((one, other) => (tops.get(one) ?? 0) - (tops.get(other) ?? 0))).toEqual(names.toSorted((one, other) => one.localeCompare(other, 'ru')));
});

test('the page has no doubts about a strange quantity: a warning would tell the figure', async ({ page, pageLine, shop, stock }) => {
  const { plenty } = await writeBooks(shop);
  const pages = new CountPages(page, stock.system.webUrl);
  const questions: string[] = [];
  page.on('dialog', (dialog) => {
    questions.push(dialog.message());
    void dialog.dismiss();
  });
  await pages.openCount();
  await pages.begin(ANNA, shop.warehouse, plenty);
  const textWith = async (quantity: string): Promise<string> => {
    await pages.field(plenty).fill(quantity);
    await pages.field(plenty).blur();
    await sleep(500);
    const look = await pages.field(plenty).evaluate((field) => {
      const { color, backgroundColor, borderColor } = getComputedStyle(field);
      return [color, backgroundColor, borderColor].join(' ');
    });
    return `${await pages.text()} ${look}`;
  };
  const usual = await textWith('4,137');
  for (const strange of ['999999,999', '0,001', '41,37']) expect(await textWith(strange), strange).toBe(usual);

  await pages.field(plenty).fill('999999,999');
  await pages.mainButton.tap();

  await expect.poll(() => pageLine.sent.length, 'one press is enough').toBe(1);
  await pages.expectText(/излишек/i);
  expect(questions).toEqual([]);
});

test('a refusal is told without a figure and without the name of an item', async ({ page, pageLine, shop, stock }) => {
  const { plenty, lacking, empty, earlier } = await writeBooks(shop);
  const pages = new CountPages(page, stock.system.webUrl);
  await pages.openCount();
  await pages.begin(ANNA, shop.warehouse, plenty, lacking, empty, earlier);
  await pages.field(plenty).fill('3,2');
  // The same form in another tab has recorded something else under this id.
  pageLine.breakFor('documents', 'server silent');
  await pages.mainButton.tap();
  await pages.expectText(SERVER_SILENT, SILENT_SERVER_TIMEOUT_MS);
  const id = String(pageLine.sent[0]?.body['id']);
  await stock.record('goods_receipt', documentOf(stock.newWarehouse(), [documentLine(plenty, '1', '1')], { id }));
  const watch = new BookWatch(page, FIGURES);
  await watch.start(COUNT_HEADING);
  pageLine.repair();

  await pages.mainButton.tap();
  await pages.expectText(/уже/i);

  expect(await watch.leaks()).toEqual([]);
  expect(await watch.answered(), 'the refusal was listened to').toContain('/api/stock-counts');
  watch.stop();
  expect(await pages.chosen(WHO)).toContain(ANNA);
});

test.describe('the watcher itself', () => {
  test('finds a figure however it is written, and nothing else', () => {
    const told = ['{"quantity":"4.137"}', 'По учёту 4,137 кг', 'около 4,1 кг', '4.14', '3 151,69 ₽', '3 151,7', '"3151.69071"', '3152 ₽', '762 ₽/кг', '762₽', '{"hint":762}', '761.83', '-4.137', '−4,137'];
    for (const text of told) expect.soft(findFigures(text, ['4.137', '3151.69071', '761.83']), text).not.toEqual([]);
    const innocent = [
      '2026-12-26T10:00:04.137Z',
      '"01994137-4137-7137-8137-000003151690"',
      'Посчитано 4 из 13',
      '14,137 кг',
      '0,4137',
      'Проба 4137af12, товар',
      // Warehouses and goods of the scenarios have random names, and some look like a rounded price.
      'Кладовая 762df7cd',
      'Кладовая e19b762f',
      'Проба a762c3d4, товар',
      '3,2 кг',
      '4 кг',
      '360 ₽',
      '4,2 кг',
      '7620',
    ];
    for (const text of innocent) expect.soft(findFigures(text, ['4.137', '3151.69071', '761.83']), text).toEqual([]);
  });

  /** A page as small as it can be: it asks one question and shows one text under the heading of the count. */
  async function openSmallPage(page: Page, answer: unknown, shown: string): Promise<void> {
    await page.route('http://small.test/**', (route) =>
      new URL(route.request().url()).pathname.startsWith('/api/')
        ? route.fulfill({ json: answer })
        : route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="ru"><body><main><h1>Склад</h1><p>4,137 кг</p></main></body></html>' }),
    );
    await openPage(page, 'http://small.test/');
    await page.evaluate((text) => {
      Reflect.set(globalThis, 'beginCount', async () => {
        const main = document.querySelector('main');
        if (!main) return;
        main.innerHTML = '<h1>Инвентаризация</h1><p></p>';
        await (await fetch('/api/count-sheet')).json();
        const place = main.querySelector('p');
        if (place) place.textContent = text;
        // Only for a moment.
        await new Promise((resolve) => setTimeout(resolve, 50));
        if (place) place.textContent = 'Посчитано 0 из 4';
      });
    }, shown);
  }

  async function findLeaks(page: Page, answer: unknown, shown = 'Введите, сколько есть'): Promise<string[]> {
    await openSmallPage(page, answer, shown);
    const watch = new BookWatch(page, FIGURES);
    await watch.start(COUNT_HEADING);
    await page.evaluate(() => (Reflect.get(globalThis, 'beginCount') as () => Promise<void>)());
    expect(await watch.answered()).toEqual(['/api/count-sheet']);
    const leaks = await watch.leaks();
    watch.stop();
    return leaks;
  }

  const ITEM: Named & { readonly unit: string } = { id: '01994137-0000-7000-8000-000000004137', name: 'Куриное филе', unit: 'kg' };

  test('is silent if nothing is told, although the page before was full of figures', async ({ page }) => {
    expect(await findLeaks(page, { items: [{ stockItemId: ITEM.id, name: ITEM.name, unit: 'kg', kind: 'goods' }] })).toEqual([]);
  });

  for (const [what, answer, shown] of [
    ['a figure in an answer that the page does not show', { items: [{ ...counted(ITEM, '4.137') }] }, undefined],
    ['a figure under a name that nobody expects', { items: [{ name: ITEM.name, hint: 'по учёту 4,137' }] }, undefined],
    ['a field of the books, even if it is empty', { items: [{ name: ITEM.name, bookQuantity: null }] }, undefined],
    ['a figure that is on the page for a moment', { items: [] }, 'По учёту 4,137 кг'],
    ['a rounded sum on the page', { items: [] }, 'Примерно 3 152 ₽'],
    ['a mark without any number', { items: [] }, 'ниже нуля'],
  ] as const) {
    test(`finds ${what}`, async ({ page }) => {
      expect(await findLeaks(page, answer, shown)).not.toEqual([]);
    });
  }
});

test('a count that another person records meanwhile tells the form nothing', async ({ counts, page, shop, stock }) => {
  const { plenty, lacking, empty, earlier } = await writeBooks(shop);
  const pages = new CountPages(page, stock.system.webUrl);
  const watch = new BookWatch(page, [...FIGURES, '8.641']);
  await pages.openCount();
  await watch.start(COUNT_HEADING);
  await pages.begin(ANNA, shop.warehouse, plenty, lacking, empty, earlier);
  await pages.field(plenty).fill('3');
  expect((await counts.send(countOf(shop.warehouse, [counted(plenty, '8.641')]), await stock.user())).status).toBe(201);
  await pages.lookAgain();
  await sleep(LONGER_THAN_A_PAUSE_MS);

  await expect(pages.field(plenty)).toHaveValue('3');
  expect(await watch.leaks()).toEqual([]);
  watch.stop();
});
