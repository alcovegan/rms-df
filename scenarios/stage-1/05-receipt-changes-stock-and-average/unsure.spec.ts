import type { Page } from '@playwright/test';

import { databaseClock } from '../../support/database.js';
import type { SentDocument } from '../../support/page-line.js';
import { PHONE_WIDTH } from '../../support/readability.js';
import { documentLine, documentOf, minutesAgo, type Named } from '../../support/stock-api.js';
import { ITEM, shownQuantity, StockPages, WAREHOUSE, WHO } from '../../support/stock-pages.js';
import { ANNA, CHICKEN, expect, PETR, type StockSystem, test } from '../../support/stock-system.js';

/** What a phone may be wrong about: whether its document has arrived, what time it is, whether the content is the same. */
test.describe.configure({ mode: 'default', timeout: 60_000 });
test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true });

const CREATED = 201;
const REPEATED = 200;
const CONFLICT = 409;
const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;
const CLEAR = /очистить/i;
const SILENT_SERVER_TIMEOUT_MS = 20_000;

async function fill(pages: StockPages, warehouse: Named): Promise<void> {
  await pages.choose(WHO, ANNA);
  await pages.choose(WAREHOUSE, warehouse.name);
  await pages.fillLine({ item: CHICKEN, quantity: '9,5', price: '360' });
}

/** Everything that belongs to the document: nothing of it can be changed, or all of it can. */
async function expectEditable(pages: StockPages, isEditable: boolean): Promise<void> {
  for (const field of [pages.quantity(), pages.price()]) {
    await expect.poll(() => field.isEditable(), { timeout: SILENT_SERVER_TIMEOUT_MS }).toBe(isEditable);
  }
  for (const name of [WHO, WAREHOUSE, ITEM]) {
    await expect.poll(() => pages.isChoiceOpen(name), `the choice ${String(name)}`).toBe(isEditable);
  }
  await expect.poll(() => pages.canAddLine(), 'a new line').toBe(isEditable);
}

/** Runs in the page: the middle of the element is on the screen and nothing lies on it. */
function isOnTop(element: Element): boolean {
  const { left, top, width, height } = element.getBoundingClientRect();
  const found = document.elementFromPoint(left + width / 2, top + height / 2);
  return found !== null && (element.contains(found) || found.contains(element));
}

async function openForm(stock: StockSystem, page: Page, address: 'stock/receipt' | 'stock/opening'): Promise<StockPages> {
  const pages = new StockPages(page, stock.system.webUrl);
  await pages.open(address);
  return pages;
}

for (const trouble of ['answer lost', 'server silent', 'server hangs', 'proxy answers', 'database down'] as const) {
  test(`${trouble}: nobody knows whether the receipt is recorded, so it can be repeated but not changed`, async ({
    page,
    pageLine,
    stock,
  }) => {
    const warehouse = stock.newWarehouse();
    const pages = await openForm(stock, page, 'stock/receipt');
    await fill(pages, warehouse);
    await expectEditable(pages, true);

    pageLine.breakFor('documents', trouble);
    await pages.mainButton.tap();
    await expectEditable(pages, false);
    await expect(pages.mainButton).toBeEnabled({ timeout: SILENT_SERVER_TIMEOUT_MS });
    await pages.expectText(/повтор/i);
    pageLine.repair();
    await pages.open('stock/receipt');
    await expectEditable(pages, false);
    await expect(pages.quantity()).toHaveValue('9,5');
    await pages.mainButton.tap();

    await pages.expectText(shownQuantity('9.5'));
    expect(await stock.onlyRow(warehouse)).toMatchObject({ quantity: '9.5', cost: '3420' });
    const [first, second, ...more] = pageLine.sent;
    expect(more).toEqual([]);
    expect(second, 'the same document').toEqual(first);
    await pages.startNext();
    await expectEditable(pages, true);
  });
}

test('a refusal after an unknown outcome makes everything clear: the form can be changed again', async ({
  page,
  pageLine,
  stock,
}) => {
  const warehouse = stock.newWarehouse();
  const pages = await openForm(stock, page, 'stock/opening');
  await fill(pages, warehouse);
  pageLine.breakFor('documents', 'server silent');
  await pages.mainButton.tap();
  await expectEditable(pages, false);
  const lines = [documentLine(await stock.item(), '5', '340')];
  await stock.record('stocktake', documentOf(warehouse, lines, { happenedAt: minutesAgo(1) }));

  pageLine.repair();
  await pages.mainButton.tap();

  await pages.expectText(/уже|нельзя|не первы/i);
  await expectEditable(pages, true);
  await expect(pages.quantity()).toHaveValue('9,5');
});

/** Moves the clock of the phone, also while the page is open. */
async function moveClock(page: Page, offsetMs: number): Promise<void> {
  await page.evaluate((offset) => {
    Object.assign(globalThis, { phoneClockOffset: offset });
  }, offsetMs);
}

/** Has to be called before the page is opened. */
async function giveOwnClock(page: Page, offsetMs: number): Promise<void> {
  await page.addInitScript((offset) => {
    const RealDate = Date;
    const phone = Object.assign(globalThis, { phoneClockOffset: offset });
    const now = () => RealDate.now() + phone.phoneClockOffset;
    globalThis.Date = new Proxy(RealDate, {
      construct: (target, args: unknown[]) => Reflect.construct(target, args.length === 0 ? [now()] : args) as Date,
      get: (target, name) => (name === 'now' ? now : (Reflect.get(target, name) as unknown)),
    });
  }, offsetMs);
}

/** How far the clock of the phone is from the real time. */
async function phoneClockError(page: Page): Promise<number> {
  return Math.abs((await page.evaluate(() => Date.now())) - Date.now());
}

async function open5Kg(stock: StockSystem, warehouse: Named): Promise<void> {
  const lines = [documentLine(await stock.item(), '5', '340')];
  await stock.record('stocktake', documentOf(warehouse, lines, { happenedAt: minutesAgo(1) }));
}

function momentError(stock: StockSystem, sent: SentDocument | undefined): number {
  return Math.abs(Date.parse(String(sent?.body['happenedAt'])) - databaseClock(stock.container));
}

for (const [what, offsetMs] of [
  ['two hours fast', 2 * HOUR_MS],
  ['two hours slow', -2 * HOUR_MS],
] as const) {
  test(`a phone that is ${what} records a receipt of now`, async ({ page, pageLine, stock }) => {
    await giveOwnClock(page, offsetMs);
    const warehouse = stock.newWarehouse();
    // A slow phone would put the receipt before this opening balance.
    await open5Kg(stock, warehouse);
    const pages = await openForm(stock, page, 'stock/receipt');
    expect(await phoneClockError(page), 'the clock is really wrong').toBeGreaterThan(HOUR_MS);
    await fill(pages, warehouse);

    await pages.mainButton.tap();

    await expect.poll(() => stock.onlyRow(warehouse)).toMatchObject({ quantity: '14.5', cost: '5120' });
    expect(momentError(stock, pageLine.sent[0])).toBeLessThan(MINUTE_MS);
  });

  test(`a phone that becomes right again after having been ${what}, with the form open, records a receipt of now`, async ({
    page,
    pageLine,
    stock,
  }) => {
    await giveOwnClock(page, offsetMs);
    const warehouse = stock.newWarehouse();
    await open5Kg(stock, warehouse);
    const pages = await openForm(stock, page, 'stock/receipt');
    await fill(pages, warehouse);
    await moveClock(page, 0);
    expect(await phoneClockError(page)).toBeLessThan(MINUTE_MS);

    await pages.mainButton.tap();

    await expect.poll(() => stock.onlyRow(warehouse)).toMatchObject({ quantity: '14.5', cost: '5120' });
    expect(momentError(stock, pageLine.sent[0])).toBeLessThan(MINUTE_MS);
  });
}

for (const [trouble, words] of [
  ['server silent', /сервер не отвечает/i],
  ['database down', /база данных недоступна/i],
] as const) {
  test(`${trouble} before the sending: without the right time nothing is sent, and the form stays open`, async ({
    page,
    pageLine,
    stock,
  }) => {
    await giveOwnClock(page, -2 * HOUR_MS);
    const warehouse = stock.newWarehouse();
    const pages = await openForm(stock, page, 'stock/receipt');
    await fill(pages, warehouse);

    pageLine.breakFor('questions', trouble);
    await pages.mainButton.tap();
    await pages.expectText(words, SILENT_SERVER_TIMEOUT_MS);
    expect(pageLine.sent, 'the time of the phone is wrong').toEqual([]);
    pageLine.repair();
    await expectEditable(pages, true);
    await expect(pages.quantity()).toHaveValue('9,5');
    await pages.quantity().fill('9');
    await pages.mainButton.tap();

    await expect.poll(() => stock.onlyRow(warehouse)).toMatchObject({ quantity: '9', cost: '3240' });
    expect(pageLine.sent).toHaveLength(1);
    expect(momentError(stock, pageLine.sent[0])).toBeLessThan(MINUTE_MS);
  });
}

test('goods that somebody has counted meanwhile: the page does not lead to counting them twice', async ({
  page,
  pageLine,
  stock,
}) => {
  const warehouse = stock.newWarehouse();
  const pages = await openForm(stock, page, 'stock/receipt');
  await fill(pages, warehouse);
  pageLine.breakFor('documents', 'server silent');
  await pages.mainButton.tap();
  await expectEditable(pages, false);
  await expect(pages.action(CLEAR), 'nobody knows yet whether it is recorded').toHaveCount(0);
  // The shelf is counted together with what has just been brought.
  const chicken = await stock.item();
  const happenedAt = new Date(databaseClock(stock.container)).toISOString();
  await stock.record('stocktake', documentOf(warehouse, [documentLine(chicken, '14.5', '353')], { happenedAt }));
  pageLine.repair();

  await pages.mainButton.tap();
  await expectEditable(pages, true);
  await pages.expectText(/начальн[а-я]+ остат/i);
  await pages.expectText(/уже/i);
  await pages.expectNoText(/подождите|[a-z]+_[a-z]+/i);
  await pages.action(CLEAR).tap();

  await expect(pages.quantity()).toHaveValue('');
  await expect(pages.price()).toHaveValue('');
  expect(await pages.chosen(WAREHOUSE), 'the person and the warehouse stay').toContain(warehouse.name);
  expect(await pages.chosen(WHO)).toContain(ANNA);
  expect(await stock.onlyRow(warehouse)).toMatchObject({ quantity: '14.5' });
  await pages.open('stock/receipt');
  await expect(pages.quantity(), 'the draft is really gone').toHaveValue('');
  // What comes next is another document.
  await fill(pages, warehouse);
  await pages.mainButton.tap();
  await expect.poll(() => stock.onlyRow(warehouse)).toMatchObject({ quantity: '24' });
  expect(pageLine.sent.at(-1)?.body['id']).not.toBe(pageLine.sent[0]?.body['id']);
});

test('a draft for another warehouse than the chosen one says so', async ({ page, stock }) => {
  const [first, second] = [stock.newWarehouse(), stock.newWarehouse()];
  const pages = await openForm(stock, page, 'stock/receipt');
  await fill(pages, first);
  await pages.expectNoText(/черновик/i);

  await pages.goTo('stock');
  await pages.choose(WAREHOUSE, second.name);
  await pages.startDocument('stock/receipt');

  await pages.expectText(new RegExp(`черновик[^.]{0,40}${first.name}`, 'i'));
  expect(await pages.chosen(WAREHOUSE)).toContain(first.name);
});

test.describe('on a small phone', () => {
  test.use({ viewport: { width: PHONE_WIDTH, height: 640 } });

  test('the first mistake can be seen after pressing the button, wherever the page was', async ({ page, pageLine, stock }) => {
    const warehouse = stock.newWarehouse();
    const pages = await openForm(stock, page, 'stock/receipt');
    await fill(pages, warehouse);
    for (let line = 1; line < 4; line += 1) {
      await pages.addLine();
      await pages.fillLine({ item: CHICKEN, quantity: '1', price: '360' }, line);
    }
    const calm = await pages.textsNear(pages.price());
    await pages.price().fill('360,005');

    for (let top = 0; top <= 600; top += 60) {
      await page.evaluate((y) => {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        window.scrollTo(0, y);
      }, top);
      await pages.mainButton.tap();
      await expect
        .poll(() => pages.price().evaluate(isOnTop), `the field, the page was at ${top}`)
        .toBe(true);
      const [message = ''] = (await pages.textsNear(pages.price())).filter((text) => !calm.includes(text));
      expect(message).toMatch(/[а-яё]{3,}/i);
      const shown = pages.main.getByText(message, { exact: true }).first();
      expect(await shown.evaluate(isOnTop), `the message, the page was at ${top}`).toBe(true);
    }
    expect(pageLine.sent).toEqual([]);
  });
});

test('the same numbers and the same moment written in another way are the same content', async ({ stock }) => {
  const warehouse = stock.newWarehouse();
  const [chicken, user] = await Promise.all([stock.item(), stock.user()]);
  const receipt = documentOf(warehouse, [documentLine(chicken, '9.5', '360')], { happenedAt: minutesAgo(1) });
  await stock.record('goods_receipt', receipt, user);

  const respelled = {
    'zeros at the end': { ...receipt, lines: [documentLine(chicken, '9.50', '360.00')] },
    'no milliseconds that say nothing': { ...receipt, happenedAt: receipt.happenedAt.replace(/Z$/, '000Z') },
  };
  for (const [what, body] of Object.entries(respelled)) {
    expect.soft((await stock.api.send('goods_receipt', body, user)).status, what).toBe(REPEATED);
  }
  expect(await stock.onlyRow(warehouse)).toMatchObject({ quantity: '9.5', cost: '3420' });
});

test('the same document from another person is refused, and the log keeps the first one', async ({ stock }) => {
  const warehouse = stock.newWarehouse();
  const [chicken, anna, petr] = await Promise.all([stock.item(), stock.user(ANNA), stock.user(PETR)]);
  const receipt = documentOf(warehouse, [documentLine(chicken, '9.5', '360')]);
  expect((await stock.api.send('goods_receipt', receipt, anna)).status).toBe(CREATED);

  const { status, body } = await stock.api.send('goods_receipt', receipt, petr);

  expect({ status, body }).toEqual({ status: CONFLICT, body: { error: 'recorded_differently' } });
  const entries = (await stock.api.auditLog()).filter(({ documentId }) => documentId === receipt.id);
  expect(entries.map(({ userName }) => userName)).toEqual([ANNA]);
});

test('an id that is already taken by another content is told in words, and the values can go under a new one', async ({
  page,
  pageLine,
  stock,
}) => {
  const warehouse = stock.newWarehouse();
  const [chicken, user] = await Promise.all([stock.item(), stock.user()]);
  const pages = await openForm(stock, page, 'stock/receipt');
  await fill(pages, warehouse);
  pageLine.breakFor('documents', 'server silent');
  await pages.mainButton.tap();
  await expectEditable(pages, false);
  // The form is closed already while it asks for the time, and only then the receipt leaves.
  await expect.poll(() => pageLine.sent.length).toBe(1);
  // The same form in another tab has recorded something else under this id.
  const id = String(pageLine.sent[0]?.body['id']);
  await stock.record('goods_receipt', documentOf(warehouse, [documentLine(chicken, '1', '360')], { id }), user);
  pageLine.repair();

  await pages.mainButton.tap();
  await pages.expectText(/уже/i);
  await pages.expectNoText(/[a-z]+_[a-z]+/);
  await expect(pages.quantity()).toHaveValue('9,5');
  expect(await stock.onlyRow(warehouse)).toMatchObject({ quantity: '1' });
  await pages.action(/нов(ая|ый|ую)/i).first().tap();
  if ((await stock.onlyRow(warehouse))?.quantity === '1') await pages.mainButton.tap();

  await expect.poll(() => stock.onlyRow(warehouse)).toMatchObject({ quantity: '10.5', cost: '3780' });
  expect(pageLine.sent.at(-1)?.body['id']).not.toBe(id);
});
