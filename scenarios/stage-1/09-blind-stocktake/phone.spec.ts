import type { Locator, Page } from '@playwright/test';

import { SERVER_SILENT } from '../../support/app-page.js';
import { AGREES, CHANGED_SINCE, CLEAR, COUNT_ADDRESS, CountPages, GUESSED, MISTYPED, NOT_COUNTED, NOT_FOR_PEOPLE, shownFound, shownProgress, shownShortage, shownSurplus } from '../../support/count-pages.js';
import { databaseClock } from '../../support/database.js';
import { named } from '../../support/kitchen-pages.js';
import { expectNotReloaded, markAsLoadedOnce } from '../../support/open-page.js';
import { LONG_ITEM } from '../../support/prepared-counts.js';
import { MIN_BUTTON_SIZE, PHONE_WIDTH } from '../../support/readability.js';
import type { Shop } from '../../support/sales-system.js';
import { ADVICE } from '../../support/status-page.js';
import { documentLine, documentOf, minutesAgo, type Named, type StockItem } from '../../support/stock-api.js';
import { counted, countOf, sheetAddress } from '../../support/stock-counts-api.js';
import { expect, fourKilograms, S4, test } from '../../support/stock-counts-system.js';
import { shownAverage, shownQuantity, WAREHOUSE } from '../../support/stock-pages.js';
import { ANNA, PETR, type StockSystem } from '../../support/stock-system.js';

/** A person in the storeroom with a phone in one hand. Nearly everything here goes through the real server and database. */
test.describe.configure({ mode: 'default', timeout: 90_000 });
test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true });

const OPENING_BALANCE = /начальн[а-яё]+ остат/i;
/** A result asks as often as other pages that change rarely. */
const RESULT_UPDATE_TIMEOUT_MS = 40_000;
/** More than a page may wait for a silent server, see ticket 01. */
const SILENT_SERVER_TIMEOUT_MS = 20_000;

/** Runs in the page: the middle of the element is on the screen and nothing lies on it. */
function isOnTop(element: Element): boolean {
  const { left, top, width, height } = element.getBoundingClientRect();
  const found = document.elementFromPoint(left + width / 2, top + height / 2);
  return found !== null && (element.contains(found) || found.contains(element));
}

function pagesOf(stock: StockSystem, page: Page): CountPages {
  return new CountPages(page, stock.system.webUrl);
}

/** So many items with ten of each, by name. */
async function shelf(shop: Shop, stock: StockSystem, size: number): Promise<StockItem[]> {
  const items = await Promise.all(Array.from({ length: size }, (_, index) => shop.goods(index % 3 === 0 ? 'l' : 'kg')));
  await shop.receive(items.map((item) => [item, '10', '100'] as const), 100);
  expect(await stock.api.stock(shop.warehouse)).toHaveLength(size);
  return items.toSorted((one, other) => one.name.localeCompare(other.name, 'ru'));
}

function at<T>(all: readonly T[], index: number): T {
  const found = all.at(index);
  if (found === undefined) throw new Error(`There is nothing at ${index}`);
  return found;
}

/** Everything that the page has sent as lines, quantity by item. */
function linesOf(body: Readonly<Record<string, unknown>> | undefined): unknown {
  return body?.['lines'];
}

test('S4 on the phone: from the stock over the count to the result, the stock and the journal', async ({ page, pageLine, shop, stock }) => {
  const { chicken } = await fourKilograms(shop);
  const pages = pagesOf(stock, page);

  await test.step('the count: nobody has to choose the item', async () => {
    await pages.open('stock');
    await pages.choose(WAREHOUSE, shop.warehouse.name);
    await pages.waitForBlock([named(chicken), shownQuantity('4')]);
    await pages.startCount();
    expect(await pages.chosen(WAREHOUSE), 'suggested from the stock').toContain(shop.warehouse.name);
    await pages.begin(PETR, shop.warehouse, chicken);
    await expect(pages.field(chicken)).toHaveValue('');
    await pages.expectText(shownProgress(0, 1));
    await pages.field(chicken).fill('3,2');
    await pages.expectText(shownProgress(1, 1));
    await test.info().attach('count', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
    await pages.mainButton.tap();
  });

  await test.step('the result', async () => {
    const found = await pages.waitForBlock([named(chicken), shownQuantity('3.2'), shownQuantity('4'), shownShortage('0.8', '282.48')]);
    expect(found.text).not.toMatch(AGREES);
    await pages.expectNoText(GUESSED);
    await pages.expectNoText(NOT_FOR_PEOPLE);
    await test.info().attach('result', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
    expect(pageLine.sent).toHaveLength(1);
    expect(pageLine.sent[0]).toMatchObject({ path: '/api/stock-counts', body: { warehouseId: shop.warehouse.id, lines: [counted(chicken, '3.2')] } });
    expect(await stock.onlyRow(shop.warehouse)).toMatchObject({ quantity: '3.2', cost: '1129.9310344827' });
  });

  await test.step('the stock is what was counted, at the same average', async () => {
    await pages.goTo('stock');
    await pages.waitForBlock([named(chicken), shownQuantity('3.2'), shownAverage('353.10')]);
  });

  await test.step('the journal: who, when, where and what was missing, and the way to the result', async () => {
    const [entry] = await stock.api.auditLog();
    const time = await page.evaluate((moment) => new Date(moment).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }), entry?.at ?? '');
    await pages.goTo('journal');
    const written = await pages.waitForBlock([named(shop.warehouse), /инвентаризац/i, new RegExp(PETR), new RegExp(time), named(chicken), shownQuantity('3.2'), /недостач/i, shownQuantity('0.8')]);
    expect(written.text, 'there is no price to be corrected').not.toMatch(/исправить цену/i);
    await expect(pages.correctionLink(entry?.documentId ?? '-')).toHaveCount(0);
    await pages.main.locator(`a[href$="/${COUNT_ADDRESS}/${entry?.documentId}"]`, { hasText: /открыть итог/i }).tap();
    await expect(pages.countHeading).toBeVisible();
    await pages.waitForBlock([named(chicken), shownShortage('0.8', '282.48')]);
    await pages.expectText(new RegExp(PETR));
    await pages.expectText(named(shop.warehouse));
  });
});

test.describe('one hand on a small phone', () => {
  test.use({ viewport: { width: PHONE_WIDTH, height: 640 } });

  test('all items are there, several of them at once, large enough for a thumb, and the bar never leaves', async ({ page, shop, stock }) => {
    const items = await shelf(shop, stock, 11);
    const pages = pagesOf(stock, page);
    await pages.openCount();
    await pages.begin(ANNA, shop.warehouse, ...items);

    await expect(pages.fields).toHaveCount(11);
    for (const item of items) {
      const field = pages.field(item);
      await expect(field).toHaveAttribute('inputmode', 'decimal');
      await expect(field).toHaveAttribute('enterkeyhint', 'next');
      const box = await field.boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(MIN_BUTTON_SIZE);
      expect(box?.height).toBeGreaterThanOrEqual(MIN_BUTTON_SIZE);
      await pages.waitForBlock([named(item), new RegExp(item.unit === 'l' ? 'л(?![а-яё])' : 'кг(?![а-яё])')]);
    }
    await pages.field(at(items, 5)).evaluate((field) => field.scrollIntoView({ block: 'center' }));
    const seen = await pages.fields.evaluateAll((fields) =>
      fields.filter((field) => {
        const { left, top, width, height } = field.getBoundingClientRect();
        return field.contains(document.elementFromPoint(left + width / 2, top + height / 2));
      }).length,
    );
    expect(seen, 'rows on the screen at once').toBeGreaterThanOrEqual(4);

    const button = await pages.mainButton.boundingBox();
    expect(button?.height).toBeGreaterThanOrEqual(MIN_BUTTON_SIZE);
    for (const top of [0, 300, 100_000]) {
      await page.evaluate((y) => window.scrollTo(0, y), top);
      await expect(pages.mainButton, `the page is at ${top}`).toBeInViewport({ ratio: 1 });
      const progress = pages.main.getByText(shownProgress(0, 11)).last();
      expect(await progress.evaluate(isOnTop), `the progress, the page is at ${top}`).toBe(true);
    }
    // Nothing that sticks to the edge of the screen lies on the last field: a tap must get through to it.
    await pages.field(at(items, -1)).tap();
    await expect(pages.field(at(items, -1))).toBeFocused();
  });

  test('Enter goes from field to field, and every next one is free of the bar', async ({ page, pageLine, shop, stock }) => {
    const items = await shelf(shop, stock, 11);
    const pages = pagesOf(stock, page);
    await pages.openCount();
    await pages.begin(ANNA, shop.warehouse, ...items);

    await pages.field(at(items, 0)).tap();
    for (const [index, item] of items.entries()) {
      const field = pages.field(item);
      await expect(field, `item ${index + 1}`).toBeFocused();
      await expect.poll(() => field.evaluate(isOnTop), `item ${index + 1} is free`).toBe(true);
      const [box, bar] = [await field.boundingBox(), await pages.mainButton.boundingBox()];
      expect((box?.y ?? 0) + (box?.height ?? 0), 'the whole field stands above the button').toBeLessThanOrEqual(bar?.y ?? 0);
      expect(box?.y).toBeGreaterThanOrEqual(0);
      await page.keyboard.type(`${index + 1},5`);
      await page.keyboard.press('Enter');
    }
    await pages.expectText(shownProgress(11, 11));
    expect(await pages.values()).toEqual(items.map((_, index) => `${index + 1},5`));
    expect(pageLine.sent, 'Enter in the last field records nothing: only the button does').toEqual([]);

    await pages.mainButton.tap();
    await expect.poll(() => pageLine.sent.length).toBe(1);
    expect(linesOf(pageLine.sent[0]?.body)).toEqual(items.map((item, index) => counted(item, `${index + 1}.5`)));
  });

  test('the first mistake can be seen after pressing the button, wherever the page was', async ({ page, pageLine, shop, stock }) => {
    const items = await shelf(shop, stock, 11);
    const pages = pagesOf(stock, page);
    await pages.openCount();
    await pages.begin(ANNA, shop.warehouse, ...items);
    const wrong = pages.field(at(items, 6));
    await pages.field(at(items, 0)).fill('1');
    const calm = await pages.textsNear(wrong);
    await wrong.fill('3,2005');

    for (const top of [0, 250, 100_000]) {
      await page.evaluate((y) => {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        window.scrollTo(0, y);
      }, top);
      await pages.mainButton.tap();
      await expect.poll(() => wrong.evaluate(isOnTop), `the field, the page was at ${top}`).toBe(true);
      const [message = ''] = (await pages.textsNear(wrong)).filter((text) => !calm.includes(text) && /знак|запят/i.test(text));
      expect(message, 'three decimal places are the most').not.toBe('');
      expect(await pages.main.getByText(message, { exact: true }).first().evaluate(isOnTop), `the message, the page was at ${top}`).toBe(true);
    }
    expect(pageLine.sent).toEqual([]);
  });
});

test('an empty field was not counted: only what was typed is sent, and the other items stay as they are', async ({ page, pageLine, shop, stock }) => {
  const [first, second, third] = (await shelf(shop, stock, 3)) as [StockItem, StockItem, StockItem];
  const pages = pagesOf(stock, page);
  await pages.openCount();
  await pages.begin(ANNA, shop.warehouse, first, second, third);
  await pages.expectText(NOT_COUNTED);
  await pages.expectText(shownProgress(0, 3));
  await pages.field(first).fill('9.5');
  await pages.field(second).fill('7');
  await pages.expectText(shownProgress(2, 3));
  await pages.field(second).fill('');
  await pages.expectText(shownProgress(1, 3));
  // There is nothing of it: that is a quantity too.
  await pages.field(third).fill('0');
  await pages.expectText(shownProgress(2, 3));

  await pages.mainButton.tap();

  await pages.waitForBlock([named(third), shownShortage('10', '1000.00', third.unit)]);
  await pages.waitForBlock([named(first), shownShortage('0.5', '50.00', first.unit)]);
  expect(pageLine.sent).toHaveLength(1);
  expect(linesOf(pageLine.sent[0]?.body)).toEqual([counted(first, '9.5'), counted(third, '0')]);
  const left = new Map((await stock.api.stock(shop.warehouse)).map(({ stockItemId, quantity }) => [stockItemId, quantity]));
  expect([first, second, third].map(({ id }) => left.get(id))).toEqual(['9.5', '10', '0']);
});

test('without any quantity nothing is sent, and the page says why', async ({ page, pageLine, shop, stock }) => {
  const items = await shelf(shop, stock, 2);
  const pages = pagesOf(stock, page);
  await pages.openCount();
  await pages.begin(ANNA, shop.warehouse, ...items);
  const before = await pages.text();

  if (await pages.mainButton.isEnabled()) await pages.mainButton.tap();

  await expect.poll(() => pages.text(), 'the page says what is missing').not.toBe(before);
  await pages.expectText(/хотя бы|ничего не (введено|посчитано)|ни одного|введите/i);
  expect(pageLine.sent).toEqual([]);
  await pages.field(at(items, 0)).fill('1');
  await pages.mainButton.tap();
  await expect.poll(() => pageLine.sent.length).toBe(1);
});

test('a mistake is named next to its field, and nothing is sent until it is corrected', async ({ page, pageLine, shop, stock }) => {
  const [first, second] = (await shelf(shop, stock, 2)) as [StockItem, StockItem];
  const pages = pagesOf(stock, page);
  await pages.openCount();
  await pages.begin(ANNA, shop.warehouse, first, second);
  await pages.field(second).fill('1');
  const field = pages.field(first);
  const calm = await pages.textsNear(field);

  for (const mistake of ['-1', '3,2005', '1000000', '1e3', '3,2,1', 'abc', '3 кг']) {
    await field.fill(mistake);
    await field.blur();
    if (await pages.mainButton.isEnabled()) await pages.mainButton.tap();
    const message = async () => (await pages.textsNear(field)).filter((text) => !calm.includes(text)).join(' ');
    await expect.poll(message, `a message next to "${mistake}"`).toMatch(/[а-яё]{3,}/i);
    await expect(field, 'the field throws nothing away').toHaveValue(mistake);
    expect(pageLine.sent, `nothing is sent with "${mistake}"`).toEqual([]);
  }
  await field.fill('3,200');
  await pages.mainButton.tap();
  await expect.poll(() => pageLine.sent.length).toBe(1);
  expect(await stock.api.stock(shop.warehouse)).toHaveLength(2);
});

test('what was typed belongs to its warehouse', async ({ page, pageLine, shop, stock }) => {
  const oil = await shop.goods('l');
  const other = stock.newWarehouse();
  // The same item stands on both sheets: a quantity typed for the wrong shelf would not be noticed.
  await shop.receive([[oil, '10', '100']], 100);
  await stock.record('goods_receipt', documentOf(other, [documentLine(oil, '20', '100')], { happenedAt: minutesAgo(100) }));
  const pages = pagesOf(stock, page);
  await pages.openCount();
  await pages.begin(ANNA, shop.warehouse, oil);
  await pages.field(oil).fill('9,');

  await pages.choose(WAREHOUSE, other.name);
  await expect(pages.field(oil)).toHaveValue('');
  await pages.expectText(shownProgress(0, 1));
  await pages.field(oil).fill('19');
  await pages.choose(WAREHOUSE, shop.warehouse.name);
  await expect(pages.field(oil)).toHaveValue('9,');
  await pages.goTo('journal');
  await pages.openCount();
  await pages.begin(ANNA, shop.warehouse, oil);
  await expect(pages.field(oil), 'also after loading the page again').toHaveValue('9,');

  await pages.field(oil).fill('9');
  await pages.mainButton.tap();
  await pages.expectText(shownShortage('1', '100.00', 'l'));
  expect(pageLine.sent[0]?.body).toMatchObject({ warehouseId: shop.warehouse.id, lines: [counted(oil, '9')] });
  await pages.openCount();
  await pages.choose(WAREHOUSE, shop.warehouse.name);
  await expect(pages.field(oil), 'a recorded count is not a draft any more').toHaveValue('');
  await pages.choose(WAREHOUSE, other.name);
  await expect(pages.field(oil), 'the other shelf is still being counted').toHaveValue('19');
  expect((await stock.onlyRow(other))?.quantity).toBe('20');
});

test('another warehouse chosen on «Склад» never gets the quantities of the first one', async ({ page, shop, stock }) => {
  const oil = await shop.goods('l');
  const other = stock.newWarehouse();
  await shop.receive([[oil, '10', '100']], 100);
  await stock.record('goods_receipt', documentOf(other, [documentLine(oil, '20', '100')], { happenedAt: minutesAgo(100) }));
  const pages = pagesOf(stock, page);
  await pages.openCount();
  await pages.begin(ANNA, shop.warehouse, oil);
  await pages.field(oil).fill('9');

  await pages.goTo('stock');
  await pages.choose(WAREHOUSE, other.name);
  await pages.startCount();
  await expect(pages.field(oil)).toBeVisible();

  // Either the chosen warehouse, and then nothing is typed, or the draft, and then the page calls it one.
  if ((await pages.chosen(WAREHOUSE)).includes(other.name)) await expect(pages.field(oil)).toHaveValue('');
  else await pages.expectText(new RegExp(`черновик[^.]{0,40}${shop.warehouse.name}`, 'i'));
  await pages.choose(WAREHOUSE, shop.warehouse.name);
  await expect(pages.field(oil)).toHaveValue('9');
});

test('an item that comes onto the sheet meanwhile appears, and what was typed stays with its item', async ({ page, pageLine, shop, stock }) => {
  const [first, second] = [{ id: '01990000-0000-7000-8000-000000000921', name: 'Базилик' }, { id: '01990000-0000-7000-8000-000000000922', name: 'Ваниль' }];
  const early = { id: '01990000-0000-7000-8000-000000000923', name: 'Абрикосы' };
  const sheetOf = (...items: readonly Named[]) => ({ [sheetAddress(shop.warehouse)]: { items: items.map(({ id, name }) => ({ stockItemId: id, name, unit: 'kg', kind: 'goods' })) } });
  pageLine.answerWith(sheetOf(first, second));
  const pages = pagesOf(stock, page);
  await pages.openCount();
  await pages.begin(ANNA, shop.warehouse, first, second);
  await pages.field(second).fill('7');
  await pages.field(first).tap();
  await page.keyboard.type('3,');

  pageLine.answerWith(sheetOf(early, first, second));
  await pages.lookAgain();
  await expect(pages.field(early)).toBeVisible();

  await expect(pages.field(first), 'the person goes on typing').toBeFocused();
  await page.keyboard.type('2');
  expect(await pages.values()).toEqual(['', '3,2', '7']);
  await pages.expectText(shownProgress(2, 3));
  pageLine.refuseWith(409, { error: 'no_opening_balance' });
  await pages.mainButton.tap();
  await expect.poll(() => pageLine.sent.length).toBe(1);
  expect(linesOf(pageLine.sent[0]?.body)).toEqual([counted(first, '3.2'), counted(second, '7')]);
});

test('a delivery recorded by somebody else brings its item onto the open sheet by itself', async ({ page, shop, stock }) => {
  const [oil, salt] = [await shop.goods('l'), await shop.goods()];
  await shop.receive([[oil, '10', '100']], 100);
  const pages = pagesOf(stock, page);
  await pages.openCount();
  await pages.begin(ANNA, shop.warehouse, oil);
  await pages.field(oil).fill('9');
  await markAsLoadedOnce(page);

  await shop.receive([[salt, '1', '20']], 50);

  await expect(pages.field(salt)).toBeVisible({ timeout: RESULT_UPDATE_TIMEOUT_MS });
  await expect(pages.field(oil)).toHaveValue('9');
  await expectNotReloaded(page);
});

test('32 typed for 3.2: the result says how to put it right, and counting again does', async ({ page, pageLine, shop, stock }) => {
  const { chicken } = await fourKilograms(shop);
  const pages = pagesOf(stock, page);
  await pages.openCount();
  await pages.begin(ANNA, shop.warehouse, chicken);
  await pages.expectNoText(MISTYPED);
  await pages.field(chicken).fill('32');
  await pages.field(chicken).blur();
  await pages.expectNoText(MISTYPED);
  pageLine.breakFor('documents', 'answer lost');
  await pages.mainButton.tap();
  await pages.expectText(/не отвечает|нет ответа|нет связи/i);
  await pages.expectNoText(MISTYPED);
  pageLine.repair();
  await pages.mainButton.tap();

  // 28 kg at 5120 / 14.5 are 9886.8965517241.
  await pages.waitForBlock([named(chicken), shownSurplus('28', '9886.90')]);
  await pages.expectText(MISTYPED);
  await expect(pages.countAgain).toBeVisible();
  await pages.countAgain.tap();
  await pages.expectForm();
  await pages.begin(ANNA, shop.warehouse, chicken);
  await expect(pages.field(chicken)).toHaveValue('');
  await pages.expectNoText(MISTYPED);
  await pages.field(chicken).fill('3,2');
  await pages.mainButton.tap();

  // 11299.3103448275 for 32 kg now, and 28.8 kg of them are gone again.
  await pages.waitForBlock([named(chicken), shownShortage('28.8', '10169.38')]);
  await pages.expectText(MISTYPED);
  expect(await stock.onlyRow(shop.warehouse), 'as if nobody had been wrong').toMatchObject({ quantity: '3.2', averagePrice: '353.1' });
  const counted32 = (await stock.api.auditLog()).filter(({ warehouseName }) => warehouseName === shop.warehouse.name).slice(0, 2);
  expect(counted32.map(({ lines }) => lines[0]?.quantity), 'both stay in the journal').toEqual(['3.2', '32']);
});

for (const [way, open] of [
  [
    'from the journal',
    async (pages: CountPages, id: string) => {
      await pages.goTo('journal');
      await pages.main.locator(`a[href$="/${COUNT_ADDRESS}/${id}"]`).tap();
      await expect(pages.countHeading).toBeVisible();
    },
  ],
  ['by its address', (pages: CountPages, id: string) => pages.openResult(id)],
] as const) {
  test(`a result opened ${way}: counting again and the stock are about its own warehouse, whatever was looked at last`, async ({ counts, page, shop, stock }) => {
    // The same two items stand in both warehouses, so nobody would notice the wrong one.
    const [oil, salt] = [await shop.goods('l'), await shop.goods()];
    const other = stock.newWarehouse();
    await shop.receive([[oil, '4', '100'], [salt, '10', '20']], 100);
    await stock.record('goods_receipt', documentOf(other, [documentLine(oil, '70', '100'), documentLine(salt, '50', '20')], { happenedAt: minutesAgo(100) }));
    const body = countOf(shop.warehouse, [counted(oil, '32')]);
    expect((await counts.send(body, await stock.user())).status).toBe(201);
    const pages = pagesOf(stock, page);
    await pages.openCount();
    await pages.begin(ANNA, shop.warehouse, oil, salt);
    await pages.field(salt).fill('9');
    await pages.choose(WAREHOUSE, other.name);
    await pages.field(oil).fill('69');
    const lookAtOther = async () => {
      await pages.goTo('stock');
      await pages.choose(WAREHOUSE, other.name);
      await pages.waitForBlock([named(oil), shownQuantity('70', 'l')]);
    };

    await lookAtOther();
    await open(pages, body.id);
    await pages.waitForBlock([named(oil), shownSurplus('28', '2800.00', 'l')]);
    await pages.countAgain.tap();
    await pages.expectForm();
    await expect.poll(() => pages.chosen(WAREHOUSE), 'the warehouse of the count').toContain(shop.warehouse.name);
    await expect(pages.field(oil)).toHaveValue('');
    await expect(pages.field(salt), 'what was typed for it stays').toHaveValue('9');
    await pages.choose(WAREHOUSE, other.name);
    await expect(pages.field(oil), 'and what was typed for the other one').toHaveValue('69');

    await lookAtOther();
    await open(pages, body.id);
    await pages.waitForBlock([named(oil), shownSurplus('28', '2800.00', 'l')]);
    await pages.action(/открыть склад/i).first().tap();
    await expect(pages.heading('stock')).toBeVisible();
    await expect.poll(() => pages.chosen(WAREHOUSE)).toContain(shop.warehouse.name);
    await pages.waitForBlock([named(oil), shownQuantity('32', 'l')]);
  });
}

test('a count that got through only the second time shows what was typed, although more has come since', async ({ page, pageLine, shop, stock }) => {
  const oil = await shop.goods('l');
  await shop.receive([[oil, '10', '100']], 100);
  const pages = pagesOf(stock, page);
  await pages.openCount();
  await pages.begin(ANNA, shop.warehouse, oil);
  await pages.field(oil).fill('9');
  pageLine.breakFor('documents', 'server silent');
  await pages.mainButton.tap();
  await pages.expectText(SERVER_SILENT, SILENT_SERVER_TIMEOUT_MS);
  const id = String(pageLine.sent[0]?.body['id']);
  // It happens after the count, so the stock in the answer is 14 l and not what was counted.
  await stock.record('goods_receipt', documentOf(shop.warehouse, [documentLine(oil, '5', '100')], { happenedAt: new Date(databaseClock(stock.container)).toISOString() }));
  pageLine.repair();
  const release = pageLine.holdQuestions(`/api/stock-counts/${id}`);

  await pages.mainButton.tap();

  // No later answer can put anything right here.
  const told = await pages.waitForBlock([named(oil), shownShortage('1', '100.00', 'l')]);
  expect(told.text, 'what somebody has counted').toMatch(shownQuantity('9', 'l'));
  await pages.expectNoText(shownQuantity('14', 'l'));
  expect((await stock.onlyRow(shop.warehouse))?.quantity).toBe('14');
  release();
  await pages.openResult(id);
  await pages.waitForBlock([named(oil), shownQuantity('9', 'l'), shownShortage('1', '100.00', 'l')]);
  await pages.expectNoText(shownQuantity('14', 'l'));
});

test('goods that are not on the sheet need an opening balance, and there is a way to it', async ({ page, shop, stock }) => {
  const oil = await shop.goods('l');
  await shop.receive([[oil, '10', '100']], 100);
  const pages = pagesOf(stock, page);
  await pages.open('stock');
  await pages.choose(WAREHOUSE, shop.warehouse.name);
  await pages.startCount();
  await pages.begin(ANNA, shop.warehouse, oil);
  await pages.expectText(OPENING_BALANCE);
  const way = pages.action(OPENING_BALANCE).first();
  const [below, last] = [await way.boundingBox(), await pages.field(oil).boundingBox()];
  expect(below?.y ?? 0, 'below the list').toBeGreaterThan(last?.y ?? 0);
  expect(below?.height).toBeGreaterThanOrEqual(MIN_BUTTON_SIZE);

  await way.tap();

  await expect(pages.heading('stock/opening')).toBeVisible();
  expect(await pages.chosen(WAREHOUSE)).toContain(shop.warehouse.name);
});

test('a warehouse without any documents: nothing to be counted, the page says what to do first', async ({ page, shop, stock }) => {
  const pages = pagesOf(stock, page);
  await pages.openCount();
  await pages.choose(WAREHOUSE, shop.warehouse.name);

  await pages.expectText(OPENING_BALANCE);
  expect(await pages.text()).toMatch(ADVICE);
  await expect(pages.fields).toHaveCount(0);
  await expect(pages.mainButton, 'there is nothing to be recorded').toHaveCount(0);
  await pages.expectNoText(/посчитано/i);
  await pages.action(OPENING_BALANCE).first().tap();
  await expect(pages.heading('stock/opening')).toBeVisible();
});

test('an item without an opening balance: the refusal in words, with the way to it, and what was typed stays', async ({ page, pageLine, shop, stock }) => {
  const oil = await shop.goods('l');
  await shop.receive([[oil, '10', '100']], 100);
  const pages = pagesOf(stock, page);
  await pages.openCount();
  await pages.begin(ANNA, shop.warehouse, oil);
  await pages.field(oil).fill('9');
  const calm = await pages.text();
  pageLine.refuseWith(409, { error: 'no_opening_balance' });

  await pages.mainButton.tap();

  await expect.poll(async () => (await pages.text()).replace(calm, '')).not.toBe('');
  await expect(pages.action(CLEAR).first(), 'after a refusal the form can be emptied').toBeVisible();
  await pages.expectText(/не записан|ничего не записано/i);
  await pages.expectText(OPENING_BALANCE);
  await expect(pages.action(OPENING_BALANCE).first()).toBeVisible();
  await pages.expectNoText(NOT_FOR_PEOPLE);
  await expect(pages.field(oil)).toBeEditable();
  await expect(pages.field(oil)).toHaveValue('9');
});

test('the result updates itself when something from before the count comes later, and says what it was at first', async ({ counts, page, shop, stock }) => {
  const [oil, salt] = [await shop.goods('l'), await shop.goods()];
  await shop.receive([[oil, '10', '100'], [salt, '2', '20']], S4.delivery);
  const body = countOf(shop.warehouse, [counted(oil, '9'), counted(salt, '2.5')], { happenedAt: shop.iso(S4.count) });
  expect((await counts.send(body, await stock.user())).status).toBe(201);
  const pages = pagesOf(stock, page);
  await pages.openResult(body.id);
  const before = await pages.waitForBlock([named(oil), shownShortage('1', '100.00', 'l')]);
  expect(before.text).not.toMatch(CHANGED_SINCE);
  await markAsLoadedOnce(page);

  await shop.receive([[oil, '10', '200']], S4.sales);

  // 20 l for 3000, 9 were counted: 11 are missing at 150.
  const changed = await pages.waitForBlock([named(oil), shownShortage('11', '1650.00', 'l')], RESULT_UPDATE_TIMEOUT_MS);
  await pages.expectText(CHANGED_SINCE);
  await pages.waitForBlock([named(oil), shownQuantity('1', 'l'), shownFound('100.00')]);
  expect(changed.text).not.toMatch(named(salt));
  await pages.waitForBlock([named(salt), shownSurplus('0.5', '10.00')]);
  await expectNotReloaded(page);
});

test('a long name does not push the field away', async ({ page, pageLine, shop, stock }) => {
  const long = { id: '01990000-0000-7000-8000-000000000931', name: LONG_ITEM };
  pageLine.answerWith({ [sheetAddress(shop.warehouse)]: { items: [{ stockItemId: long.id, name: long.name, unit: 'kg', kind: 'goods' }] } });
  const pages = pagesOf(stock, page);
  await pages.openCount();
  await pages.begin(ANNA, shop.warehouse, long);
  const field: Locator = pages.field(long);
  // A million less a gram has to be readable while it is typed.
  await field.fill('999999,999');
  expect(await field.evaluate((element) => element.scrollWidth <= element.clientWidth), 'the whole number can be seen').toBe(true);
  const box = await field.boundingBox();
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(PHONE_WIDTH);
});
