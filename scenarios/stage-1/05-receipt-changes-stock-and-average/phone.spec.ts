import type { Page } from '@playwright/test';

import { MIN_BUTTON_SIZE, PHONE_WIDTH } from '../../support/readability.js';
import type { SentDocument } from '../../support/page-line.js';
import { documentLine, documentOf, minutesAgo, type Named } from '../../support/stock-api.js';
import {
  ITEM,
  shownAverage,
  shownChange,
  shownMoney,
  shownQuantity,
  type StockAddress,
  StockPages,
  WAREHOUSE,
  WHO,
} from '../../support/stock-pages.js';
import { ANNA, CHICKEN, CREAM, EGG, expect, PETR, type StockSystem, test } from '../../support/stock-system.js';

/** A person in the venue with a phone in one hand. Everything here goes through the real server and database. */
test.describe.configure({ mode: 'default', timeout: 60_000 });
test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true });

/** More than a page may wait for a silent server, see ticket 01. */
const SILENT_SERVER_TIMEOUT_MS = 20_000;
const SILENCE_OR_DATABASE = /не отвечает|нет ответа|нет связи|недоступн/i;
const OPENED = { quantity: '5', cost: '1700', averagePrice: '340.00' };
const RECEIVED = { quantity: '14.5', cost: '5120', averagePrice: '353.10' };

/** An address with the warehouse of the scenario chosen, and 5 kg of chicken at 340 in it if asked for. */
async function openAt(stock: StockSystem, page: Page, address: StockAddress, warehouse: Named): Promise<StockPages> {
  const pages = new StockPages(page, stock.system.webUrl);
  await pages.open(address);
  if (address === 'stock') await pages.choose(WAREHOUSE, warehouse.name);
  return pages;
}

async function openingOf(stock: StockSystem, warehouse: Named): Promise<void> {
  const body = documentOf(warehouse, [documentLine(await stock.item(), '5', '340')], { happenedAt: minutesAgo(30) });
  await stock.record('stocktake', body);
}

async function fillReceipt(pages: StockPages, warehouse: Named, quantity = '9,5', price = '360'): Promise<void> {
  await pages.choose(WHO, ANNA);
  await pages.choose(WAREHOUSE, warehouse.name);
  await pages.fillLine({ item: CHICKEN, quantity, price });
}

async function expectFilled(pages: StockPages, warehouse: Named, quantity = '9,5', price = '360'): Promise<void> {
  await expect(pages.quantity()).toHaveValue(quantity);
  await expect(pages.price()).toHaveValue(price);
  expect(await pages.chosen(WHO)).toContain(ANNA);
  expect(await pages.chosen(WAREHOUSE)).toContain(warehouse.name);
  expect(await pages.chosen(ITEM)).toContain(CHICKEN);
}

function idsOf(sent: readonly SentDocument[]): unknown[] {
  return sent.map(({ body }) => body['id']);
}

test('from the opening balance over a receipt to the stock and the journal', async ({ page, pageLine, stock }) => {
  const warehouse = stock.newWarehouse();
  const pages = await openAt(stock, page, 'stock', warehouse);
  await expect(pages.action(/принять товар/i).first()).toBeVisible();

  await test.step('the opening balance: 5 kg at 340', async () => {
    await pages.startDocument('stock/opening');
    await pages.choose(WHO, ANNA);
    await pages.choose(WAREHOUSE, warehouse.name);
    await pages.fillLine({ item: CHICKEN, quantity: '5', price: '340' });
    await pages.mainButton.tap();
    await pages.expectText(/5 кг/);
    await expect.poll(() => stock.onlyRow(warehouse)).toMatchObject({ quantity: '5', cost: '1700' });
  });

  await test.step('the receipt: 9.5 kg at 360', async () => {
    await pages.goTo('stock');
    expect(await pages.chosen(WAREHOUSE), 'the chosen warehouse is remembered').toContain(warehouse.name);
    await pages.waitForBlock([/Куриное филе/, shownQuantity('5'), shownAverage('340.00'), shownMoney('1700')]);
    await pages.startDocument('stock/receipt');
    await pages.choose(WHO, PETR);
    await pages.choose(WAREHOUSE, warehouse.name);
    await pages.fillLine({ item: CHICKEN, quantity: '9,5', price: '360' });
    await pages.expectText(shownMoney('3420'));
    await test.info().attach('receipt', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
    await pages.mainButton.tap();
    await pages.expectText(shownChange('5', RECEIVED));
    await test.info().attach('received', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
  });

  await test.step('the stock', async () => {
    await pages.goTo('stock');
    const row = [/Куриное филе/, shownQuantity('14.5'), shownAverage('353.10'), shownMoney('5120')];
    await pages.waitForBlock(row);
    await test.info().attach('stock', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
  });

  await test.step('the journal: who, when, what and where, the newest above', async () => {
    const entries = (await stock.api.auditLog()).filter(({ warehouseName }) => warehouseName === warehouse.name);
    const times = await page.evaluate(
      (moments) => moments.map((at) => new Date(at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })),
      entries.map(({ at }) => at),
    );
    await pages.goTo('journal');
    const where = new RegExp(warehouse.name);
    const receipt = await pages.waitForBlock([where, /Пётр Лебедев/, /при[её]м|приня/i, shownQuantity('9.5'), new RegExp(times[0] ?? '-')]);
    const opening = await pages.waitForBlock([where, /Анна Волкова/, /начальн|инвентариз/i, shownQuantity('5'), new RegExp(times[1] ?? '-')]);
    expect(receipt.text, 'only this entry').not.toMatch(/Анна Волкова/);
    expect(receipt.bottom).toBeLessThanOrEqual(opening.top + 1);
    await pages.expectNoText(/[a-z]+_[a-z]+/);
    await test.info().attach('journal', { body: await page.screenshot(), contentType: 'image/png' });
  });

  expect(pageLine.sent.map(({ path }) => path)).toEqual(['/api/stocktakes', '/api/goods-receipts']);
});

test('two receipts in a row are two documents, and the second form is empty', async ({ page, pageLine, stock }) => {
  const warehouse = stock.newWarehouse();
  await openingOf(stock, warehouse);
  const pages = await openAt(stock, page, 'stock/receipt', warehouse);

  await fillReceipt(pages, warehouse);
  await pages.mainButton.tap();
  await pages.expectText(shownChange('5', RECEIVED));
  await pages.startNext();
  await expect(pages.price()).toHaveValue('');
  // Exactly the same goods once more: only the id tells that this is another receipt.
  await fillReceipt(pages, warehouse);
  await pages.mainButton.tap();

  await pages.expectText(shownChange('14.5', { quantity: '24', cost: '8540', averagePrice: '355.83' }));
  expect(await stock.onlyRow(warehouse)).toMatchObject({ quantity: '24', cost: '8540' });
  expect(new Set(idsOf(pageLine.sent)).size).toBe(2);
});

test('the page tells the change of the real stock, also if somebody else has received goods meanwhile', async ({
  page,
  stock,
}) => {
  const warehouse = stock.newWarehouse();
  await openingOf(stock, warehouse);
  const pages = await openAt(stock, page, 'stock/receipt', warehouse);
  await fillReceipt(pages, warehouse);
  await stock.record('goods_receipt', documentOf(warehouse, [documentLine(await stock.item(), '10', '360')]));

  await pages.mainButton.tap();

  await pages.expectText(shownChange('15', { quantity: '24.5', cost: '8720', averagePrice: '355.92' }));
});

test.describe('a receipt that may or may not have arrived', () => {
  test('the answer is lost on the way: the button is pressed again and the receipt counts once', async ({
    page,
    pageLine,
    stock,
  }) => {
    const warehouse = stock.newWarehouse();
    await openingOf(stock, warehouse);
    const pages = await openAt(stock, page, 'stock/receipt', warehouse);
    await fillReceipt(pages, warehouse);

    pageLine.breakFor('documents', 'answer lost');
    await pages.mainButton.tap();
    await pages.expectText(SILENCE_OR_DATABASE);
    expect(await stock.onlyRow(warehouse), 'the server has recorded it').toMatchObject({ quantity: '14.5' });
    await expectFilled(pages, warehouse);
    pageLine.repair();
    await pages.mainButton.tap();

    await pages.expectText(shownChange('5', RECEIVED));
    await pages.expectNoText(SILENCE_OR_DATABASE);
    expect(await stock.onlyRow(warehouse)).toMatchObject({ quantity: '14.5', cost: '5120' });
    const [first, second, ...more] = pageLine.sent;
    expect(more).toEqual([]);
    expect(second, 'the same document, also its moment').toEqual(first);
  });

  test('the answer is lost, the person leaves, comes back and presses the button: it still counts once', async ({
    page,
    pageLine,
    stock,
  }) => {
    const warehouse = stock.newWarehouse();
    const pages = await openAt(stock, page, 'stock/receipt', warehouse);
    await fillReceipt(pages, warehouse);
    pageLine.breakFor('documents', 'answer lost');
    await pages.mainButton.tap();
    await pages.expectText(SILENCE_OR_DATABASE);
    pageLine.repair();

    await pages.goTo('journal');
    await pages.open('stock/receipt');
    await expectFilled(pages, warehouse);
    await pages.mainButton.tap();

    await pages.expectText(shownChange('0', { quantity: '9.5', cost: '3420', averagePrice: '360.00' }));
    expect(await stock.onlyRow(warehouse)).toMatchObject({ quantity: '9.5', cost: '3420' });
    expect(new Set(idsOf(pageLine.sent)).size).toBe(1);
  });

  test('two quick taps record it once', async ({ page, pageLine, stock }) => {
    const warehouse = stock.newWarehouse();
    await openingOf(stock, warehouse);
    const pages = await openAt(stock, page, 'stock/receipt', warehouse);
    await fillReceipt(pages, warehouse);
    await pages.mainButton.scrollIntoViewIfNeeded();
    const box = await pages.mainButton.boundingBox();
    if (!box) throw new Error('The button is on the screen');
    const release = pageLine.hold();

    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    release();

    await pages.expectText(shownChange('5', RECEIVED));
    expect(await stock.onlyRow(warehouse)).toMatchObject({ quantity: '14.5', cost: '5120' });
    expect(new Set(idsOf(pageLine.sent)).size).toBe(1);
  });

  for (const trouble of ['server silent', 'proxy answers', 'server hangs', 'database down'] as const) {
    test(`${trouble}: the page says so, keeps what was entered, and the button repeats the document`, async ({
      page,
      pageLine,
      stock,
    }) => {
      const warehouse = stock.newWarehouse();
      const pages = await openAt(stock, page, 'stock/receipt', warehouse);
      await fillReceipt(pages, warehouse);

      pageLine.breakFor('documents', trouble);
      await pages.mainButton.tap();
      const expected = trouble === 'database down' ? /база данных недоступна/i : SILENCE_OR_DATABASE;
      await pages.expectText(expected, SILENT_SERVER_TIMEOUT_MS);
      await expectFilled(pages, warehouse);
      expect(await stock.api.stock(warehouse)).toEqual([]);
      pageLine.repair();
      await pages.mainButton.tap();

      await pages.expectText(shownQuantity('9.5'));
      await expect.poll(() => stock.onlyRow(warehouse)).toMatchObject({ quantity: '9.5', cost: '3420' });
      expect(new Set(idsOf(pageLine.sent)).size).toBe(1);
    });
  }
});

test('a refusal of the server is told in words, and what was entered stays', async ({ page, pageLine, stock }) => {
  const warehouse = stock.newWarehouse();
  await openingOf(stock, warehouse);
  const pages = await openAt(stock, page, 'stock/opening', warehouse);
  await fillReceipt(pages, warehouse, '7', '340');
  const before = await pages.text();

  await pages.mainButton.tap();
  await expect.poll(() => pageLine.sent.length).toBe(1);
  await expect.poll(() => pages.text()).not.toBe(before);
  await pages.expectText(/уже|нельзя|не первы/i);

  await expectFilled(pages, warehouse, '7', '340');
  await pages.expectNoText(/[a-z]+_[a-z]+|сервер не отвечает/i);
  expect(await stock.onlyRow(warehouse)).toMatchObject({ quantity: OPENED.quantity, cost: OPENED.cost });
});

test('several lines: comma and point, added and removed lines, two prices of one item, the sum', async ({
  page,
  pageLine,
  stock,
}) => {
  const warehouse = stock.newWarehouse();
  const pages = await openAt(stock, page, 'stock/receipt', warehouse);
  await fillReceipt(pages, warehouse, '9,5', '360,5');
  await pages.addLine();
  await pages.fillLine({ item: EGG, quantity: '30', price: '12' }, 1);
  await pages.addLine();
  await pages.fillLine({ item: CHICKEN, quantity: '0.125', price: '340.04' }, 2);
  await pages.addLine();
  await pages.fillLine({ item: CREAM, quantity: '999999,999', price: '0' }, 3);

  // 9.5 x 360.5 = 3424.75, 30 x 12 = 360, 0.125 x 340.04 = 42.505: exactly half a kopeck goes up.
  await pages.expectText(shownMoney('3827.26'));
  await pages.removeLine(1);
  await pages.expectText(shownMoney('3467.26'));
  await pages.mainButton.tap();
  await expect.poll(() => stock.api.stock(warehouse)).toHaveLength(2);

  const [chicken, cream] = await Promise.all([stock.item(), stock.item(CREAM)]);
  expect(pageLine.sent).toHaveLength(1);
  expect(await stock.api.stock(warehouse)).toMatchObject([
    // 3424.75 + 42.505 = 3467.255, divided by 9.625.
    { stockItemId: chicken.id, quantity: '9.625', cost: '3467.255', averagePrice: '360.23' },
    { stockItemId: cream.id, quantity: '999999.999', cost: '0', averagePrice: '0' },
  ]);
  const [entry] = await stock.api.auditLog();
  expect(entry?.lines.map(({ name, quantity }) => `${name} ${quantity}`), 'in the order of the form').toEqual([
    `${CHICKEN} 9.5`,
    `${CHICKEN} 0.125`,
    `${CREAM} 999999.999`,
  ]);
});

test('a mistake is named next to its field, and nothing is sent until it is corrected', async ({ page, pageLine, stock }) => {
  const warehouse = stock.newWarehouse();
  const pages = await openAt(stock, page, 'stock/receipt', warehouse);
  await expect(pages.quantity()).toHaveAttribute('inputmode', 'decimal');
  await expect(pages.price()).toHaveAttribute('inputmode', 'decimal');
  const calm = { quantity: await pages.textsNear(pages.quantity()), price: await pages.textsNear(pages.price()) };
  await fillReceipt(pages, warehouse);

  const press = async () => {
    // A page may also check while a person is typing and let nobody press the button until everything is right.
    await pages.price().blur();
    if (await pages.mainButton.isEnabled()) await pages.mainButton.tap();
  };
  const mistakes = {
    quantity: ['', '0', '-1', '9,5005', '1000000', '1e3', '9,5,1', 'abc'],
    price: ['', '-1', '360,005', '10000000', '1e3', '3 6 0 р'],
  } as const;
  for (const field of ['quantity', 'price'] as const) {
    const input = pages[field]();
    const right = await input.inputValue();
    for (const mistake of mistakes[field]) {
      await input.fill(mistake);
      await press();
      const message = async () => (await pages.textsNear(input)).filter((text) => !calm[field].includes(text)).join(' ');
      await expect.poll(message, `a message next to the ${field} "${mistake}"`).toMatch(/[а-яё]{3,}/i);
      expect(pageLine.sent, `nothing is sent with the ${field} "${mistake}"`).toEqual([]);
    }
    await input.fill(right);
  }

  await press();
  await expect.poll(() => stock.onlyRow(warehouse)).toMatchObject({ quantity: '9.5', cost: '3420' });
  expect(pageLine.sent).toHaveLength(1);
});

test('without a person or an item nothing is sent, an opening of zero is', async ({ page, pageLine, stock }) => {
  const warehouse = stock.newWarehouse();
  const pages = await openAt(stock, page, 'stock/opening', warehouse);
  await pages.choose(WAREHOUSE, warehouse.name);
  await pages.quantity().fill('0');
  await pages.price().fill('340');
  const before = await pages.text();
  if (await pages.mainButton.isEnabled()) await pages.mainButton.tap();
  await expect.poll(() => pages.text(), 'the page tells what is missing').not.toBe(before);
  expect(pageLine.sent).toEqual([]);

  await pages.choose(WHO, ANNA);
  await pages.choose(ITEM, CHICKEN);
  await pages.mainButton.tap();
  await expect.poll(() => stock.onlyRow(warehouse)).toMatchObject({ quantity: '0', averagePrice: null });
  await pages.goTo('stock');
  await pages.choose(WAREHOUSE, warehouse.name);
  await pages.waitForBlock([/Куриное филе/, shownQuantity('0')]);
  await pages.expectNoText(/null|NaN|undefined|Infinity/);
});

test('a draft is still there after a look at another page and after loading the page again', async ({ page, stock }) => {
  const warehouse = stock.newWarehouse();
  const pages = await openAt(stock, page, 'stock/receipt', warehouse);
  await fillReceipt(pages, warehouse, '9,', '360');
  await pages.addLine();
  await pages.fillLine({ item: EGG, quantity: '30', price: '' }, 1);

  await pages.goTo('stock');
  await pages.startDocument('stock/receipt');
  await expectFilled(pages, warehouse, '9,', '360');
  await expect(pages.quantity(1)).toHaveValue('30');
  await pages.open('stock/receipt');
  await expectFilled(pages, warehouse, '9,', '360');
  expect(await pages.chosen(ITEM, 1)).toContain(EGG);

  // Something else is being written there.
  await pages.open('stock/opening');
  await expect(pages.quantity()).toHaveValue('');

  await pages.open('stock/receipt');
  await pages.removeLine(1);
  await pages.quantity().fill('9,5');
  await pages.mainButton.tap();
  await expect.poll(() => stock.onlyRow(warehouse)).toMatchObject({ quantity: '9.5' });
  await pages.expectText(shownQuantity('9.5'));
  await pages.open('stock/receipt');
  await expect(pages.quantity(), 'a recorded receipt is not a draft any more').toHaveValue('');
});

test('the chosen warehouse is remembered, and the page does without it when it is gone', async ({ page, pageLine, stock }) => {
  const [first, second] = [stock.newWarehouse(), stock.newWarehouse()];
  await openingOf(stock, second);
  const pages = await openAt(stock, page, 'stock', first);
  await pages.expectNoText(shownQuantity('5'));
  await pages.choose(WAREHOUSE, second.name);
  await pages.waitForBlock([/Куриное филе/, shownQuantity('5')]);

  await pages.open('stock');
  await pages.waitForBlock([/Куриное филе/, shownQuantity('5')]);
  expect(await pages.chosen(WAREHOUSE)).toContain(second.name);

  pageLine.answerWith({ '/api/warehouses': { warehouses: [{ ...first, venueName: 'Пицца на Речной' }] } });
  await pages.open('stock');
  await expect.poll(() => pages.chosen(WAREHOUSE)).toContain(first.name);
  await pages.expectNoText(SILENCE_OR_DATABASE);
});

test('with many lines the thumb finds every button, and the main one is never above', async ({ page, stock }) => {
  const warehouse = stock.newWarehouse();
  const pages = await openAt(stock, page, 'stock/receipt', warehouse);
  await fillReceipt(pages, warehouse);
  for (let line = 1; line < 6; line += 1) {
    await pages.addLine();
    await pages.quantity(line).fill('1');
  }
  const last = pages.price(5);
  await last.tap();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));

  await expect(pages.mainButton).toBeInViewport({ ratio: 1 });
  const buttons = [pages.mainButton, pages.main.getByRole('button', { name: /добав|ещё/i })];
  for (const button of [...buttons, pages.main.getByRole('button', { name: /удал|убра/i }).last()]) {
    const box = await button.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(MIN_BUTTON_SIZE);
    expect(box?.height).toBeGreaterThanOrEqual(MIN_BUTTON_SIZE);
  }
  // Nothing that sticks to the edge of the screen lies on the last field: a tap must get through to it.
  await last.tap();
  await expect(last).toBeFocused();
});
