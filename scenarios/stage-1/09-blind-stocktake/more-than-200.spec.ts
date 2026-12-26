import { setTimeout as sleep } from 'node:timers/promises';

import type { Page } from '@playwright/test';

import { SERVER_SILENT } from '../../support/app-page.js';
import { CLEAR, CountPages, REST_WAITS, SHORTAGE, shownProgress } from '../../support/count-pages.js';
import { MIN_BUTTON_SIZE, PHONE_WIDTH } from '../../support/readability.js';
import type { Shop } from '../../support/sales-system.js';
import { type AuditEntry, documentLine, documentOf, minutesAgo, type Named } from '../../support/stock-api.js';
import { counted } from '../../support/stock-counts-api.js';
import { expect, test } from '../../support/stock-counts-system.js';
import { WAREHOUSE } from '../../support/stock-pages.js';
import { ANNA } from '../../support/stock-system.js';

/** A large storeroom: at most 200 quantities go at once. Nobody has to empty a field or to type anything twice. */
test.describe.configure({ mode: 'default', timeout: 180_000 });
test.use({ viewport: { width: PHONE_WIDTH, height: 640 }, isMobile: true, hasTouch: true });

const AT_ONCE = 200;
const SILENT_SERVER_TIMEOUT_MS = 20_000;
const SECOND_ANSWER_MS = 1_000;
/** By the books there are ten of each, and nine are found. */
const FOUND = '9';

interface Storeroom {
  readonly pages: CountPages;
  /** In the order of the page. */
  readonly items: readonly Named[];
}

async function openStoreroom(page: Page, shop: Shop, size: number): Promise<Storeroom> {
  const { kitchen, stock } = shop.trade;
  const goods = await kitchen.manyGoods(size);
  for (const some of [goods.slice(0, AT_ONCE), goods.slice(AT_ONCE)]) {
    await stock.record('goods_receipt', documentOf(shop.warehouse, some.map((item) => documentLine(item, '10', '1')), { happenedAt: minutesAgo(60) }));
  }
  const pages = new CountPages(page, stock.system.webUrl);
  await pages.openCount();
  await pages.begin(ANNA, shop.warehouse);
  await expect(pages.fields).toHaveCount(size);
  return { pages, items: goods.toSorted((one, other) => one.name.localeCompare(other.name, 'ru')) };
}

/** Everything but the places that nobody has counted. */
async function type({ pages }: Storeroom, uncounted: readonly number[] = []): Promise<void> {
  for (const [place, field] of (await pages.fields.all()).entries()) if (!uncounted.includes(place)) await field.fill(FOUND);
}

function linesOf(items: readonly Named[]) {
  return items.map((item) => counted(item, FOUND));
}

/** The counts of the warehouse in the journal, the first one first. */
async function countsIn({ trade, warehouse }: Shop): Promise<AuditEntry[]> {
  const entries = (await trade.stock.api.auditLog()).filter(({ action, warehouseName }) => action === 'stock_count_recorded' && warehouseName === warehouse.name);
  return entries.toReversed();
}

async function quantitiesIn({ trade, warehouse }: Shop): Promise<Map<string, string>> {
  return new Map((await trade.stock.api.stock(warehouse)).map(({ stockItemId, quantity }) => [stockItemId, quantity]));
}

test('«Записать» sends nothing, «Записать первые 200» sends them, and the rest stays typed until it is recorded', async ({ page, pageLine, shop }) => {
  const room = await openStoreroom(page, shop, 204);
  const { pages, items } = room;
  // An empty field among the first ones is no quantity, so it does not count as one of the 200.
  await type(room, [3]);
  await pages.expectText(shownProgress(203, 204));
  const typed = items.filter((_, place) => place !== 3);

  await test.step('too many at once', async () => {
    await pages.mainButton.tap();
    await expect(pages.firstPartButton).toBeVisible();
    await pages.expectText(/(?<!\d)200(?!\d)/);
    expect(pageLine.sent).toEqual([]);
    expect((await pages.values()).filter((value) => value === FOUND), 'nothing is lost').toHaveLength(203);
    await expect(pages.firstPartButton, 'where the thumb is').toBeInViewport({ ratio: 1 });
    expect((await pages.firstPartButton.boundingBox())?.height).toBeGreaterThanOrEqual(MIN_BUTTON_SIZE);
  });

  await test.step('the first 200', async () => {
    await pages.firstPartButton.tap();
    await pages.expectText(SHORTAGE);
    expect(pageLine.sent.map(({ body }) => body['lines'])).toEqual([linesOf(typed.slice(0, AT_ONCE))]);
    await pages.expectText(REST_WAITS);
  });

  const expectRest = async (when: string): Promise<void> => {
    await expect(pages.fields, when).toHaveCount(204);
    await expect.poll(() => pages.values(), when).toEqual(items.map((item) => (typed.indexOf(item) >= AT_ONCE ? FOUND : '')));
    await pages.expectText(shownProgress(3, 204));
    await expect(pages.firstPartButton, 'now all of it goes at once').toHaveCount(0);
  };
  await test.step('the way back, and the form after loading the page again', async () => {
    await pages.countAgain.tap();
    await expectRest('by the way of the result');
    await pages.openCount();
    await pages.choose(WAREHOUSE, shop.warehouse.name);
    await expectRest('after loading the page again');
  });

  await test.step('the rest', async () => {
    await pages.begin(ANNA, shop.warehouse);
    await pages.mainButton.tap();
    await pages.expectText(SHORTAGE);
    await pages.expectNoText(REST_WAITS);
    expect(pageLine.sent.map(({ body }) => body['lines'])).toEqual([linesOf(typed.slice(0, AT_ONCE)), linesOf(typed.slice(AT_ONCE))]);
    expect(new Set(pageLine.sent.map(({ body }) => body['id'])).size, 'two counts').toBe(2);
  });
  const left = await quantitiesIn(shop);
  expect(items.map(({ id }) => left.get(id)), 'only the one that nobody has counted is as it was').toEqual(items.map((_, place) => (place === 3 ? '10' : FOUND)));
  expect((await countsIn(shop)).map(({ lines }) => lines.length)).toEqual([AT_ONCE, 3]);
});

for (const trouble of ['answer lost', 'server silent'] as const) {
  test(`${trouble}: the first 200 are repeated as they were and count once, and the rest is still there`, async ({ page, pageLine, shop }) => {
    const room = await openStoreroom(page, shop, 202);
    const { pages, items } = room;
    await type(room);
    await pages.mainButton.tap();
    await expect(pages.firstPartButton).toBeVisible();

    pageLine.breakFor('documents', trouble);
    await pages.firstPartButton.tap();
    await pages.expectText(SERVER_SILENT, SILENT_SERVER_TIMEOUT_MS);
    await expect(pages.firstPartButton, 'nothing else may be sent now').toHaveCount(0);
    expect((await countsIn(shop)).length).toBe(trouble === 'answer lost' ? 1 : 0);
    pageLine.repair();
    await pages.openCount();
    await expect(pages.fields).toHaveCount(202);
    await expect(pages.fields.last()).toHaveValue(FOUND);
    await expect(pages.fields.last(), 'nobody knows yet what is recorded').not.toBeEditable();
    await pages.mainButton.tap();

    await pages.expectText(SHORTAGE);
    await pages.expectText(REST_WAITS);
    const [first, second, ...more] = pageLine.sent;
    expect(more).toEqual([]);
    expect(second, 'the same count, also its moment').toEqual(first);
    expect(first?.body['lines']).toEqual(linesOf(items.slice(0, AT_ONCE)));
    await pages.openCount();
    await pages.begin(ANNA, shop.warehouse);
    await expect.poll(() => pages.values()).toEqual(items.map((_, place) => (place < AT_ONCE ? '' : FOUND)));

    await pages.mainButton.tap();
    await pages.expectText(SHORTAGE);
    expect((await countsIn(shop)).map(({ lines }) => lines.map(({ name }) => name))).toEqual([items.slice(0, AT_ONCE), items.slice(AT_ONCE)].map((part) => part.map(({ name }) => name)));
    expect(new Set((await quantitiesIn(shop)).values())).toEqual(new Set([FOUND]));
  });
}

test('without the right time nothing leaves, two quick taps record the first 200 once, and only «Очистить форму» empties the rest', async ({ page, pageLine, shop }) => {
  const room = await openStoreroom(page, shop, 201);
  const { pages, items } = room;
  await type(room);
  await pages.mainButton.tap();
  pageLine.breakFor('questions', 'server silent');
  await pages.firstPartButton.tap();
  await pages.expectText(SERVER_SILENT, SILENT_SERVER_TIMEOUT_MS);
  expect(pageLine.sent, 'nobody has told the time').toEqual([]);
  expect(new Set(await pages.values()), 'everything is still typed').toEqual(new Set([FOUND]));
  pageLine.repair();

  await pages.mainButton.tap();
  await expect(pages.firstPartButton).toBeVisible();
  const box = await pages.firstPartButton.boundingBox();
  if (!box) throw new Error('The button is on the screen');
  const release = pageLine.hold();
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  release();
  await pages.expectText(REST_WAITS);
  await sleep(SECOND_ANSWER_MS);
  for (const sent of pageLine.sent) expect(sent, 'if there is a second one, it is the same').toEqual(pageLine.sent[0]);
  expect((await countsIn(shop)).map(({ lines }) => lines.length)).toEqual([AT_ONCE]);

  await pages.openCount();
  await pages.begin(ANNA, shop.warehouse);
  await expect(pages.fields.last()).toHaveValue(FOUND);
  await pages.fields.first().fill('8');
  pageLine.refuseWith(409, { error: 'no_opening_balance' });
  await pages.mainButton.tap();
  await expect(pages.action(CLEAR).first()).toBeVisible();
  expect(await pages.values(), 'a refusal loses nothing').toEqual(items.map((_, place) => (place === 0 ? '8' : place === AT_ONCE ? FOUND : '')));
  await pages.action(CLEAR).first().tap();
  await expect.poll(async () => new Set(await pages.values())).toEqual(new Set(['']));
});

test('a mistake after the first 200 stops nothing and stays in its field, one among them stops the sending', async ({ page, pageLine, shop }) => {
  const room = await openStoreroom(page, shop, 203);
  const { pages, items } = room;
  await type(room);
  const [among, after] = [pages.fields.nth(4), pages.fields.nth(201)];
  const recordFirst = async (): Promise<void> => {
    if (!(await pages.firstPartButton.isVisible())) await pages.mainButton.tap();
    if (await pages.firstPartButton.isVisible()) await pages.firstPartButton.tap();
  };

  await test.step('the fifth is wrong', async () => {
    const calm = await pages.textsNear(among);
    await among.fill('3,2005');
    await among.blur();
    await recordFirst();
    await expect.poll(async () => (await pages.textsNear(among)).filter((text) => !calm.includes(text)).join(' '), 'a message at the field').toMatch(/знак|запят/i);
    await sleep(SECOND_ANSWER_MS);
    expect(pageLine.sent).toEqual([]);
    await among.fill(FOUND);
  });

  await test.step('the 202nd is wrong', async () => {
    await after.fill('3,2005');
    await after.blur();
    await pages.mainButton.tap();
    await expect(pages.firstPartButton).toBeVisible();
    await pages.firstPartButton.tap();
    await pages.expectText(REST_WAITS);
    expect(pageLine.sent.map(({ body }) => body['lines'])).toEqual([linesOf(items.slice(0, AT_ONCE))]);
  });

  await test.step('it is still there, and now it stops the rest', async () => {
    await pages.countAgain.tap();
    await expect.poll(async () => (await pages.values()).slice(AT_ONCE)).toEqual([FOUND, '3,2005', FOUND]);
    await pages.mainButton.tap();
    await sleep(SECOND_ANSWER_MS);
    expect(pageLine.sent).toHaveLength(1);
    await after.fill(FOUND);
    await pages.mainButton.tap();
    await expect.poll(async () => (await countsIn(shop)).map(({ lines }) => lines.length)).toEqual([AT_ONCE, 3]);
  });
});
