import type { Page } from '@playwright/test';

import { databaseClock } from '../../support/database.js';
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

for (const [what, offsetMs] of [
  ['two hours fast', 2 * HOUR_MS],
  ['two hours slow', -2 * HOUR_MS],
] as const) {
  test(`a phone that is ${what} records a receipt of now`, async ({ page, pageLine, stock }) => {
    await page.addInitScript((offset) => {
      const RealDate = Date;
      globalThis.Date = new Proxy(RealDate, {
        construct: (target, args: unknown[]) =>
          Reflect.construct(target, args.length === 0 ? [RealDate.now() + offset] : args) as Date,
        get: (target, name) => (name === 'now' ? () => RealDate.now() + offset : (Reflect.get(target, name) as unknown)),
      });
    }, offsetMs);
    const warehouse = stock.newWarehouse();
    // A slow phone would put the receipt before this opening balance.
    const lines = [documentLine(await stock.item(), '5', '340')];
    await stock.record('stocktake', documentOf(warehouse, lines, { happenedAt: minutesAgo(1) }));
    const pages = await openForm(stock, page, 'stock/receipt');
    expect(Math.abs((await page.evaluate(() => Date.now())) - Date.now()), 'the clock is really wrong').toBeGreaterThan(
      HOUR_MS,
    );
    await fill(pages, warehouse);

    await pages.mainButton.tap();

    await expect.poll(() => stock.onlyRow(warehouse)).toMatchObject({ quantity: '14.5', cost: '5120' });
    const happenedAt = Date.parse(String(pageLine.sent[0]?.body['happenedAt']));
    expect(Math.abs(happenedAt - databaseClock(stock.container))).toBeLessThan(HOUR_MS / 60);
  });
}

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
