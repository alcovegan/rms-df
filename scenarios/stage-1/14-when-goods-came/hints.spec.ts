import { setTimeout as sleep } from 'node:timers/promises';

import type { Page } from '@playwright/test';

import {
  AFTER_COUNT,
  ANY_COUNT,
  ArrivalPages,
  BEFORE_COUNT,
  CHOOSE_EARLIER,
  COUNTED,
  IF_NOT_THEN_NOW,
  IN_OPENING_BALANCE,
  JUDGED_BY_THE_CLOCK,
  MOSCOW,
  OPENED_LATELY,
  shownMoment,
  SIDE_MATTERS,
  TAKE_OUT,
  typed,
  wholeMinute,
} from '../../support/arrival-pages.js';
import { countedItemsAddress } from '../../support/counted-items-api.js';
import { named } from '../../support/kitchen-pages.js';
import { answersWith, CHICKEN, countedItem, EGG, FLOUR, LONG, NOW, SALT, USER, WAREHOUSE_NAME } from '../../support/prepared-arrivals.js';
import { giveOwnClock } from '../../support/phone-clock.js';
import { orderLine, orderOf } from '../../support/purchases-api.js';
import { Purchases } from '../../support/purchases-system.js';
import { PHONE_WIDTH } from '../../support/readability.js';
import type { Shop } from '../../support/sales-system.js';
import { expect, test } from '../../support/shortages-system.js';
import { documentLine, documentOf } from '../../support/stock-api.js';
import { WAREHOUSE } from '../../support/stock-pages.js';
import { ANNA, type StockSystem } from '../../support/stock-system.js';

/** Two hints: the goods were counted already, and the goods were there before RMS. Neither may tell a figure. */
test.describe.configure({ mode: 'default', timeout: 60_000 });
test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true, timezoneId: MOSCOW });

const HOUR = 60;
const HOUR_MS = 3_600_000;
/** The page asks every 30 s. */
const ASKED_AGAIN_TIMEOUT_MS = 45_000;
/** In a third of that time at most one question may come. */
const QUIET_MS = 10_000;
const RECEIPT = { quantity: '9,5', price: '360' };

function pagesOf(stock: StockSystem, page: Page): ArrivalPages {
  return new ArrivalPages(page, stock.system.webUrl);
}

test.describe('counted already, and «Сейчас» is chosen', () => {
  test('only what was counted within 72 hours in this very warehouse is named, and never how much of it', async ({ page, shop, stock }) => {
    const [chicken, old, never] = [await shop.goods(), await shop.goods(), await shop.goods()];
    await shop.open([[chicken, '4', '350'], [old, '2', '100'], [never, '1', '20']], 100 * HOUR);
    await shop.count([[old, '2']], 73 * HOUR);
    await shop.count([[chicken, '13.731']], 71 * HOUR);
    const other = stock.newWarehouse();
    await stock.record('stocktake', documentOf(other, [documentLine(chicken, '4', '350')], { happenedAt: shop.iso(100 * HOUR) }));
    const pages = pagesOf(stock, page);
    await pages.open('stock/receipt');
    await pages.fillReceipt(ANNA, shop.warehouse, { item: chicken, ...RECEIPT }, { item: old, ...RECEIPT }, { item: never, ...RECEIPT });

    const hint = await pages.waitForBlock([named(chicken), COUNTED, shownMoment(shop.iso(71 * HOUR)), CHOOSE_EARLIER]);
    expect(hint.text, '73 hours are too long ago').not.toMatch(named(old));
    expect(hint.text).not.toMatch(named(never));
    await pages.expectNoText(/13[.,]7|\b14 кг/);
    await pages.expectNoText(OPENED_LATELY);

    await test.step('it is about the chosen warehouse', async () => {
      await pages.choose(WAREHOUSE, other.name);
      await expect.poll(async () => ANY_COUNT.test(await pages.text())).toBe(false);
      await pages.choose(WAREHOUSE, shop.warehouse.name);
      await pages.expectText(ANY_COUNT);
    });

    await test.step('and about what stands in the lines', async () => {
      await pages.removeLine(0);
      await expect.poll(async () => ANY_COUNT.test(await pages.text())).toBe(false);
    });
  });

  test('it goes with «Раньше» and comes back with «Сейчас»', async ({ page, shop, stock }) => {
    const chicken = await shop.goods();
    await shop.open([[chicken, '4', '350']], 10 * HOUR);
    await shop.count([[chicken, '13.5']], HOUR);
    const pages = pagesOf(stock, page);
    await pages.open('stock/receipt');
    await pages.fillReceipt(ANNA, shop.warehouse, { item: chicken, ...RECEIPT });
    await pages.expectText(CHOOSE_EARLIER);

    await pages.chooseWhen('earlier');
    await expect.poll(async () => CHOOSE_EARLIER.test(await pages.text())).toBe(false);
    await pages.chooseWhen('now');
    await pages.expectText(CHOOSE_EARLIER);
  });

  test('a phone that is two hours slow warns about a count of ten minutes ago too', async ({ page, shop, stock }) => {
    await giveOwnClock(page, -2 * HOUR_MS);
    const chicken = await shop.goods();
    await shop.open([[chicken, '4', '350']], 10 * HOUR);
    await shop.count([[chicken, '13.5']], 10);
    const pages = pagesOf(stock, page);
    await pages.open('stock/receipt');
    await pages.fillReceipt(ANNA, shop.warehouse, { item: chicken, ...RECEIPT });

    await pages.expectText(ANY_COUNT);
  });

  for (const [what, days] of [['five days fast', 5], ['five days slow', -5]] as const) {
    test(`a phone that is ${what}: the 72 hours are those of the server`, async ({ page, shop, stock }) => {
      await giveOwnClock(page, days * 24 * HOUR_MS);
      const [recent, old] = [await shop.goods(), await shop.goods()];
      await shop.open([[recent, '4', '350'], [old, '2', '100']], 200 * HOUR);
      await shop.count([[old, '2']], 100 * HOUR);
      await shop.count([[recent, '13.5']], 10 * HOUR);
      const pages = pagesOf(stock, page);
      await pages.open('stock/receipt');
      await pages.fillReceipt(ANNA, shop.warehouse, { item: recent, ...RECEIPT }, { item: old, ...RECEIPT });

      const hint = await pages.waitForBlock([named(recent), COUNTED, shownMoment(shop.iso(10 * HOUR)), CHOOSE_EARLIER]);
      expect(hint.text).not.toMatch(named(old));
    });
  }

  test('somebody counts while the form is open: the page hears of it when the person comes back, and every half a minute', async ({ page, pageLine, shop, stock }) => {
    test.setTimeout(120_000);
    const [chicken, oil] = [await shop.goods(), await shop.goods('l')];
    await shop.open([[chicken, '4', '350'], [oil, '2', '100']], 100 * HOUR);
    const pages = pagesOf(stock, page);
    await pages.open('stock/receipt');
    await pages.fillReceipt(ANNA, shop.warehouse, { item: chicken, ...RECEIPT }, { item: oil, ...RECEIPT });
    const questions = () => pageLine.asked.filter((path) => path === countedItemsAddress(shop.warehouse)).length;
    await expect.poll(questions).toBeGreaterThan(0);

    await shop.count([[chicken, '13.5']], 20);
    await pages.lookAgain();
    await pages.waitForBlock([named(chicken), COUNTED, shownMoment(shop.iso(20)), CHOOSE_EARLIER]);

    // Nobody touches the phone now.
    const asked = questions();
    await sleep(QUIET_MS);
    expect(questions() - asked, 'not every few seconds').toBeLessThanOrEqual(1);
    await shop.count([[oil, '3']], 10);
    await pages.expectText(new RegExp(`${named(oil).source}[^.]*${ANY_COUNT.source}`, 'i'), ASKED_AGAIN_TIMEOUT_MS);
    await expect(pages.quantity()).toHaveValue('9,5');
  });

  test.describe('at seven in the evening', () => {
    const at = (iso: string) => ({ lastCountedAt: iso });
    const [NOON, MORNING, YESTERDAY] = ['2026-12-27T11:00:00.000Z', '2026-12-27T06:30:00.000Z', '2026-12-26T19:05:00.000Z'];
    const OPENED_TODAY = '2026-12-27T09:00:00.000Z';

    async function openWith(stock: StockSystem, page: Page, items: readonly (typeof CHICKEN)[], phoneIsAheadMs = 0): Promise<ArrivalPages> {
      await giveOwnClock(page, Date.parse(NOW) - Date.now() + phoneIsAheadMs);
      const pages = pagesOf(stock, page);
      await pages.open('stock/receipt');
      await pages.fillReceipt(USER.name, { name: WAREHOUSE_NAME }, ...items.map((item) => ({ item, ...RECEIPT })));
      return pages;
    }

    test('«считали сегодня в 14:00»', async ({ page, pageLine, stock }) => {
      pageLine.answerWith(answersWith(countedItem(CHICKEN, at(NOON))));
      const pages = await openWith(stock, page, [CHICKEN]);
      const { text } = await pages.waitForBlock([/Куриное филе/, ANY_COUNT, CHOOSE_EARLIER]);
      expect(text).toMatch(/Куриное филе[^.]*счита[^.]*(сегодня|27 декабря)[^.]{0,5}14:00/i);
      expect(text, 'whoever knows that the goods were not counted leaves «Сейчас»').toMatch(IF_NOT_THEN_NOW);
      expect(text, 'the time alone says nothing: they may have come during the count').not.toMatch(JUDGED_BY_THE_CLOCK);
    });

    test('«считали вчера в 22:05», and not today', async ({ page, pageLine, stock }) => {
      pageLine.answerWith(answersWith(countedItem(CHICKEN, at(YESTERDAY))));
      const pages = await openWith(stock, page, [CHICKEN]);
      const { text } = await pages.waitForBlock([/Куриное филе/, ANY_COUNT]);
      expect(text).toMatch(/(вчера|26 декабря)[^.]{0,5}22:05/i);
      expect(text).not.toMatch(/сегодня/i);
    });

    test('a phone that is a day ahead does not make yesterday out of today', async ({ page, pageLine, stock }) => {
      pageLine.answerWith(answersWith(countedItem(CHICKEN, at(NOON))));
      const pages = await openWith(stock, page, [CHICKEN], 24 * HOUR_MS);
      const { text } = await pages.waitForBlock([/Куриное филе/, ANY_COUNT, CHOOSE_EARLIER]);
      expect(text).toMatch(/(сегодня|27 декабря)[^.]{0,5}14:00/i);
      expect(text).not.toMatch(/вчера/i);

      await pages.cameAt('2026-12-27T17:00');
      await expect.poll(async () => (await pages.textsNearMoment()).join(' ')).toMatch(/2\s+часа назад/i);
    });

    test('«начальный остаток ввели сегодня в 12:00»: what to do if the goods are in it and what if not, and not a word about a count', async ({ page, pageLine, stock }) => {
      pageLine.answerWith(answersWith(countedItem(CHICKEN, { openedAt: OPENED_TODAY })));
      const pages = await openWith(stock, page, [CHICKEN]);
      const { text } = await pages.waitForBlock([/Куриное филе/, OPENED_LATELY]);
      expect(text).toMatch(/(сегодня|27 декабря)[^.]{0,5}12:00/i);
      expect(text).toMatch(IF_NOT_THEN_NOW);
      expect(text).not.toMatch(JUDGED_BY_THE_CLOCK);
      expect(text).not.toMatch(ANY_COUNT);
      await pages.expectNoText(ANY_COUNT);
      await pages.chooseWhen('earlier');
      await expect.poll(async () => IN_OPENING_BALANCE.test(await pages.text()), 'nothing is typed yet').toBe(false);
    });

    test('what happened last counts, for every item: one was counted after its opening balance, one was only opened, one was opened 73 hours ago', async ({ page, pageLine, stock }) => {
      pageLine.answerWith(
        answersWith(countedItem(CHICKEN, { openedAt: MORNING, lastCountedAt: NOON }), countedItem(EGG, { openedAt: OPENED_TODAY }), countedItem(FLOUR, { openedAt: '2026-12-24T15:00:00.000Z' }), countedItem(SALT, { openedAt: '2026-12-24T17:00:00.000Z' })),
      );
      const pages = await openWith(stock, page, [CHICKEN, EGG, FLOUR, SALT]);
      const count = await pages.waitForBlock([/Куриное филе/, ANY_COUNT, CHOOSE_EARLIER]);
      const opening = await pages.waitForBlock([/Яйцо/, /Соль/, OPENED_LATELY]);

      expect(count.text, 'only the chicken was counted').not.toMatch(/Яйцо|Мука|Соль/);
      expect(count.text).toMatch(/14:00/);
      const sentence = opening.text.match(/[^.]*начальн[а-яё]+ остат[^.]*\d{1,2}:\d{2}/i)?.[0] ?? '';
      expect(sentence, 'the eggs, and the salt of 71 hours ago').toMatch(/Яйцо/);
      expect(sentence).toMatch(/Соль/);
      expect(sentence, 'the last of the two').toMatch(/12:00/);
      expect(sentence).not.toMatch(/Куриное филе|Мука/);
    });

    test('three items one after the other, each once, with the time of the last count', async ({ page, pageLine, stock }) => {
      pageLine.answerWith(answersWith(countedItem(CHICKEN, at(MORNING)), countedItem(EGG, at(NOON)), countedItem(FLOUR, at(YESTERDAY))));
      const pages = await openWith(stock, page, [CHICKEN, EGG, FLOUR, CHICKEN]);
      const { text } = await pages.waitForBlock([/Куриное филе/, /Яйцо/, /Мука/, ANY_COUNT]);
      const sentence = text.split('.').find((one) => ANY_COUNT.test(one)) ?? '';
      for (const name of [/Куриное филе/g, /Яйцо/g, /Мука/g]) expect(sentence.match(name), String(name)).toHaveLength(1);
      expect(sentence).toMatch(/14:00/);
      expect(sentence, 'true for all of them: only the last count was then').toMatch(/последн/i);
      expect(sentence).not.toMatch(/9:30|22:05|и ещё \d/i);
    });

    test('five items: two of them and «и ещё 3»', async ({ page, pageLine, stock }) => {
      const all = [CHICKEN, LONG, EGG, FLOUR, SALT];
      pageLine.answerWith(answersWith(...all.map((item) => countedItem(item, at(item === SALT ? NOON : MORNING)))));
      const pages = await openWith(stock, page, all);
      const { text } = await pages.waitForBlock([/и ещё 3(?!\d)/i, ANY_COUNT]);
      const sentence = text.match(/[^.]*и ещё 3[^.]*/i)?.[0] ?? '';
      expect(all.filter(({ name }) => sentence.includes(name)), 'two names').toHaveLength(2);
      expect(sentence, 'the last one of all five').toMatch(/14:00/);
    });

    test('with «Раньше» the page tells what the typed time means: before the count, exactly then, after it', async ({ page, pageLine, stock }) => {
      pageLine.answerWith(answersWith(countedItem(CHICKEN, at(NOON))));
      const pages = await openWith(stock, page, [CHICKEN]);
      await pages.chooseWhen('earlier');
      await expect.poll(async () => (await pages.textsNearMoment()).join(' '), 'nobody has to remember the minute').toMatch(SIDE_MATTERS);

      for (const [local, words, other] of [
        ['2026-12-27T13:59', BEFORE_COUNT, AFTER_COUNT],
        // The receipt is recorded after the count, so at the same moment it comes after it.
        ['2026-12-27T14:00', AFTER_COUNT, BEFORE_COUNT],
        ['2026-12-27T15:30', AFTER_COUNT, BEFORE_COUNT],
        ['2026-12-26T08:30', BEFORE_COUNT, AFTER_COUNT],
      ] as const) {
        await pages.typeMoment(local);
        const { text } = await pages.waitForBlock([/Куриное филе/, words]);
        expect(text, local).toMatch(/(сегодня|27 декабря)[^.]{0,5}14:00/i);
        await pages.expectNoText(other);
        await pages.expectNoText(SIDE_MATTERS);
      }
    });

    test('several items on both sides of their counts: each side in one sentence, and an item that nobody has counted in none', async ({ page, pageLine, stock }) => {
      pageLine.answerWith(answersWith(countedItem(CHICKEN, at(NOON)), countedItem(EGG, at(MORNING)), countedItem(SALT, at(NOON)), countedItem(FLOUR, { openedAt: YESTERDAY })));
      const pages = await openWith(stock, page, [CHICKEN, EGG, SALT, FLOUR]);
      await pages.cameAt('2026-12-27T12:00');

      const [before, after] = [await pages.waitForBlock([/Куриное филе/, BEFORE_COUNT]), await pages.waitForBlock([/Яйцо/, AFTER_COUNT])];
      const sentenceWith = (text: string, words: RegExp) => text.split('.').find((one) => words.test(one)) ?? '';
      const [counted, added] = [sentenceWith(before.text, BEFORE_COUNT), sentenceWith(after.text, AFTER_COUNT)];
      expect(counted).toMatch(/Соль/);
      expect(counted).toMatch(/14:00/);
      expect(counted).not.toMatch(/Яйцо|Мука/);
      expect(added).toMatch(/0?9:30/);
      expect(added).not.toMatch(/Куриное филе|Соль|Мука/);
    });

    test('a count of a hundred hours ago matters only to goods that came before it', async ({ page, pageLine, stock }) => {
      // 23 December, 15:00.
      pageLine.answerWith(answersWith(countedItem(CHICKEN, at('2026-12-23T12:00:00.000Z'))));
      const pages = await openWith(stock, page, [CHICKEN]);
      await pages.chooseWhen('earlier');
      await pages.typeMoment('2026-12-23T10:00');
      const { text } = await pages.waitForBlock([/Куриное филе/, BEFORE_COUNT]);
      expect(text).toMatch(/23 декабря[^.]{0,5}15:00/i);

      await pages.typeMoment('2026-12-24T10:00');
      await expect.poll(async () => BEFORE_COUNT.test(await pages.text())).toBe(false);
      await pages.expectNoText(AFTER_COUNT);
    });

    test('without an item that was counted lately nothing stands below the empty field', async ({ page, pageLine, stock }) => {
      pageLine.answerWith(answersWith(countedItem(CHICKEN, { openedAt: '2026-12-20T09:00:00.000Z' }), countedItem(EGG, at(NOON))));
      const pages = await openWith(stock, page, [CHICKEN]);
      await pages.chooseWhen('earlier');
      await expect(pages.momentFields.first()).toBeVisible();
      await pages.expectNoText(SIDE_MATTERS);
      // The eggs were, so the page knows it by now.
      await pages.chooseItem(EGG);
      await pages.expectText(SIDE_MATTERS);
    });
  });
});

test.describe('there before RMS, and «Раньше» is chosen', () => {
  test('the item is named, nothing is sent, and without it the rest can be recorded', async ({ page, pageLine, shop, stock }) => {
    const [chicken, oil] = [await shop.goods(), await shop.goods('l')];
    await shop.open([[oil, '2', '100']], 10 * HOUR);
    await shop.open([[chicken, '4', '350']], 5 * HOUR);
    const pages = pagesOf(stock, page);
    await pages.open('stock/receipt');
    await pages.fillReceipt(ANNA, shop.warehouse, { item: chicken, ...RECEIPT }, { item: oil, quantity: '3', price: '110' });
    await pages.cameAt(typed(shop.iso(7 * HOUR)));
    const hint = await pages.waitForBlock([named(chicken), shownMoment(shop.iso(5 * HOUR)), IN_OPENING_BALANCE, TAKE_OUT]);
    expect(hint.text, 'the oil was there earlier').not.toMatch(named(oil));
    expect(hint.text, 'if the goods are not in it').toMatch(IF_NOT_THEN_NOW);
    await test.info().attach('hint', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
    if (await pages.mainButton.isEnabled()) await pages.mainButton.tap();
    await pages.expectText(IN_OPENING_BALANCE);
    expect(pageLine.sent).toEqual([]);

    await pages.removeLine(0);
    await expect.poll(async () => IN_OPENING_BALANCE.test(await pages.text())).toBe(false);
    await pages.mainButton.tap();
    await expect.poll(async () => (await stock.api.stock(shop.warehouse)).find(({ stockItemId }) => stockItemId === oil.id)).toMatchObject({ quantity: '5' });
    expect(pageLine.sent.map(({ body }) => body['happenedAt'])).toEqual([wholeMinute(shop.iso(7 * HOUR))]);
  });

  test('exactly at the opening balance it is still in it, and a minute later it is not', async ({ page, pageLine, stock }) => {
    await giveOwnClock(page, Date.parse(NOW) - Date.now());
    pageLine.answerWith(answersWith(countedItem(CHICKEN, { openedAt: '2026-12-24T07:00:00.000Z' })));
    pageLine.refuseWith(409, { error: 'before_first_stocktake' });
    const pages = pagesOf(stock, page);
    await pages.open('stock/receipt');
    await pages.fillReceipt(USER.name, { name: WAREHOUSE_NAME }, { item: CHICKEN, ...RECEIPT });

    await pages.cameAt('2026-12-24T10:00');
    await pages.waitForBlock([/Куриное филе/, /24 декабря[^.]{0,5}10:00/i, IN_OPENING_BALANCE]);
    if (await pages.mainButton.isEnabled()) await pages.mainButton.tap();
    expect(pageLine.sent).toEqual([]);

    await pages.typeMoment('2026-12-24T10:01');
    await expect.poll(async () => IN_OPENING_BALANCE.test(await pages.text())).toBe(false);
    await pages.mainButton.tap();
    await expect.poll(() => pageLine.sent.length).toBe(1);
  });

  test('somebody else has opened the item meanwhile: the refusal gives the same advice, and then the item is named', async ({ page, pageLine, shop, stock }) => {
    const chicken = await shop.goods();
    const pages = pagesOf(stock, page);
    await pages.open('stock/receipt');
    await pages.fillReceipt(ANNA, shop.warehouse, { item: chicken, ...RECEIPT });
    await pages.cameAt(typed(shop.iso(7 * HOUR)));
    const address = countedItemsAddress(shop.warehouse);
    await expect.poll(() => pageLine.asked.includes(address)).toBe(true);
    await shop.open([[chicken, '4', '350']], 5 * HOUR);
    const asked = pageLine.asked.filter((path) => path === address).length;

    // If the page has already heard of it by itself, it does not even send it.
    if (await pages.mainButton.isEnabled()) await pages.mainButton.tap();

    await pages.waitForBlock([IN_OPENING_BALANCE, TAKE_OUT]);
    await pages.waitForBlock([named(chicken), shownMoment(shop.iso(5 * HOUR)), IN_OPENING_BALANCE]);
    expect(pageLine.asked.filter((path) => path === address).length, 'the list is asked again').toBeGreaterThan(asked);
    await pages.expectNoText(/[a-z]+_[a-z]+/);
    await expect(pages.quantity()).toHaveValue('9,5');
    expect(await pages.moment()).toBe(typed(shop.iso(7 * HOUR)));
    expect(await stock.onlyRow(shop.warehouse), 'nothing is recorded').toMatchObject({ quantity: '4' });
  });
});

test('an order whose goods are all in the opening balance: nobody says that no receipt is needed, the order goes on waiting', async ({ page, shop, stock, trade }) => {
  const purchases = new Purchases(trade.kitchen);
  const [chicken, supplier] = [await shop.goods(), purchases.supplier()];
  await shop.open([[chicken, '4', '350']], 5 * HOUR);
  const order = await purchases.order(orderOf(supplier, shop.warehouse, [orderLine('10', await purchases.agree(supplier, chicken, '360'))]));
  const pages = pagesOf(stock, page);
  await pages.openReceiptOf(order.id);

  const words = /заказ[^.]*(оста[а-яё]+|жд[её][а-яё]+|будет)[^.]*жд[её]м/i;
  const lately = await pages.waitForBlock([named(chicken), OPENED_LATELY, words]);
  expect(lately.text).not.toMatch(/при[её]мка не нужна/i);
  await pages.cameAt(typed(shop.iso(7 * HOUR)));
  const earlier = await pages.waitForBlock([named(chicken), IN_OPENING_BALANCE, TAKE_OUT, words]);
  expect(earlier.text).not.toMatch(/при[её]мка не нужна/i);
});

test('another warehouse, and nobody answers about it: nothing of the first one stands there, and its opening balance blocks nothing', async ({ page, pageLine, shop, stock }) => {
  const [chicken, other] = [await shop.goods(), stock.newWarehouse()];
  await shop.open([[chicken, '4', '350']], 5 * HOUR);
  const pages = pagesOf(stock, page);
  await pages.open('stock/receipt');
  await pages.fillReceipt(ANNA, shop.warehouse, { item: chicken, ...RECEIPT });
  await pages.cameAt(typed(shop.iso(7 * HOUR)));
  await pages.waitForBlock([named(chicken), IN_OPENING_BALANCE, TAKE_OUT]);

  // The last route is asked first.
  let isAsked = false;
  await page.route(`**${countedItemsAddress(other)}`, (route) => {
    isAsked = true;
    return route.fulfill({ status: 503, json: { error: 'database_unavailable' } });
  });
  await pages.choose(WAREHOUSE, other.name);
  await expect.poll(() => isAsked).toBe(true);
  await expect.poll(async () => IN_OPENING_BALANCE.test(await pages.text())).toBe(false);
  await pages.chooseWhen('now');
  await pages.expectNoText(OPENED_LATELY);
  await pages.chooseWhen('earlier');
  await pages.typeMoment(typed(shop.iso(7 * HOUR)));
  await pages.mainButton.tap();

  await expect.poll(() => stock.onlyRow(other)).toMatchObject({ quantity: '9.5', cost: '3420' });
  expect(pageLine.sent.map(({ body }) => [body['warehouseId'], body['happenedAt']])).toEqual([[other.id, wholeMinute(shop.iso(7 * HOUR))]]);
  expect(await stock.onlyRow(shop.warehouse)).toMatchObject({ quantity: '4' });
});

test.describe('nobody tells when something was counted', () => {
  const ANY_WAREHOUSE = '/api/warehouses/*/counted-items';
  /** What stands in the way of the hints, and never of the receipt. */
  const TROUBLES = {
    'an error': async (page: Page) => page.route(`**${ANY_WAREHOUSE}`, (route) => route.fulfill({ status: 503, json: { error: 'database_unavailable' } })),
    'no server': async (page: Page) => page.route(`**${ANY_WAREHOUSE}`, (route) => route.abort('connectionrefused')),
    'an answer that never comes': async (page: Page) => page.route(`**${ANY_WAREHOUSE}`, () => undefined),
    // As the prepared answers of earlier tickets do it: one answer for every address of a warehouse.
    'an answer about something else': async (page: Page) => page.route(`**${ANY_WAREHOUSE}`, (route) => route.fulfill({ json: { items: [{ stockItemId: CHICKEN.id, name: CHICKEN.name, unit: 'kg', quantity: '14.5' }] } })),
  } as const;

  async function record(shop: Shop, page: Page, came?: string): Promise<ArrivalPages> {
    const chicken = await shop.goods();
    await shop.open([[chicken, '4', '350']], 10 * HOUR);
    await shop.count([[chicken, '13.5']], 5 * HOUR);
    const pages = pagesOf(shop.trade.stock, page);
    await pages.open('stock/receipt');
    await pages.fillReceipt(ANNA, shop.warehouse, { item: chicken, ...RECEIPT });
    if (came !== undefined) await pages.cameAt(typed(came));
    await pages.mainButton.tap();
    return pages;
  }

  for (const [name, spoil] of Object.entries(TROUBLES)) {
    // The route of the scenario itself is asked before the line between the page and the server.
    test(`${name}: the form works without the hints and says nothing false`, async ({ page, pageLine: _pageLine, shop, stock }) => {
      await spoil(page);
      const pages = await record(shop, page, shop.iso(7 * HOUR));

      await expect.poll(async () => (await stock.onlyRow(shop.warehouse))?.cost, 'it is recorded').toBe('4820');
      await pages.waitForBlock([COUNTED, shownMoment(shop.iso(5 * HOUR))]);
      await pages.expectNoText(/не отвечает|недоступн|undefined|NaN/i);
    });
  }

  test('an opening balance that the page does not know of: the server refuses, and the words tell what to do', async ({ page, pageLine: _pageLine, shop, stock }) => {
    await TROUBLES['an error'](page);
    const pages = await record(shop, page, shop.iso(11 * HOUR));

    const refusal = await pages.waitForBlock([IN_OPENING_BALANCE, TAKE_OUT]);
    expect(refusal.text, 'if the goods are not in it').toMatch(IF_NOT_THEN_NOW);
    await pages.expectNoText(/(?<![а-яё])ниже(?![а-яё])/i); // there is nothing below
    await pages.expectNoText(/[a-z]+_[a-z]+/);
    expect(await stock.onlyRow(shop.warehouse)).toMatchObject({ quantity: '13.5', cost: '4725' });
  });
});
