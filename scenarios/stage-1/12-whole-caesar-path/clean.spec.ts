import { setTimeout as sleep } from 'node:timers/promises';

import { BookWatch, findFigures } from '../../support/book-watch.js';
import { COUNT_HEADING, CountPages, shownShortage } from '../../support/count-pages.js';
import { attachOutputOnFailure, expect, test } from '../../support/fixtures.js';
import { PurchasePages } from '../../support/purchase-pages.js';
import { PIZZA_WAREHOUSE } from '../../support/sales-system.js';
import { sheetAddress } from '../../support/stock-counts-api.js';
import { shownAverage, shownQuantity, WAREHOUSE, WHO } from '../../support/stock-pages.js';
import { ANNA, CHICKEN, PETR, type StockSystem } from '../../support/stock-system.js';
import { START_TIMEOUT_MS } from '../../support/system.js';
import { ConsoleWatch, PHONE, startWithGroup, takePicture } from './caesar-path.js';

/** S4 on a clean database: nothing has happened there but the opening balance that S4 begins with. */
test.describe.configure({ mode: 'serial', timeout: 90_000 });
test.use(PHONE);

/** What the books say about the chicken: 4 kg at 353.10. */
const BOOKS = ['4', '353.1', '1412.4'] as const;

/** «Склад» asks every three seconds. If it goes on asking after it was left, that is seen in this time. */
const LONGER_THAN_A_PAUSE_MS = 4_000;

let own: StockSystem | undefined;
test.beforeAll(async ({ checkout }) => {
  test.setTimeout(START_TIMEOUT_MS);
  own = await startWithGroup(checkout);
});
test.afterEach(async ({}, testInfo) => {
  if (own) await attachOutputOnFailure(testInfo, own.system);
});
test.afterAll(() => own?.system.destroy());

test('S4: 3.2 kg are counted instead of 4, and nobody is told of the 4 before that', async ({ page }) => {
  if (!own) throw new Error('The system of this file has not been started');
  const { api, system } = own;
  const pages = new CountPages(page, system.webUrl);
  const errors = new ConsoleWatch(page);
  const chicken = await own.item(CHICKEN);
  const warehouse = (await api.warehouses()).find(({ name }) => name === PIZZA_WAREHOUSE);
  if (!warehouse) throw new Error('Group M has the warehouse of the pizza venue');

  await test.step('there are 4 kg at 353.10', async () => {
    await pages.open('stock');
    await pages.choose(WAREHOUSE, PIZZA_WAREHOUSE);
    await pages.startDocument('stock/opening');
    await pages.choose(WHO, ANNA);
    await pages.fillLine({ item: CHICKEN, quantity: '4', price: '353,10' });
    await new PurchasePages(page, system.webUrl).mainButton.tap();
    await expect.poll(() => api.stock(warehouse)).toMatchObject([{ quantity: '4', cost: '1412.4' }]);
    await pages.goTo('stock');
    await pages.waitForBlock([new RegExp(CHICKEN), shownQuantity('4'), shownAverage('353.10')]);
    expect(findFigures(await pages.text(), BOOKS), 'the search finds all of it where it may be').toEqual(expect.arrayContaining([...BOOKS]));
    await takePicture(page, 'S4, the stock before');
  });

  await test.step('the count, and neither the page nor an answer tells what the books say', async () => {
    // Before the watcher starts: signing in loads the page again.
    await pages.signIn(PETR);
    const watch = new BookWatch(page, BOOKS);
    // Nothing that the stock has asked for is still on its way.
    await page.waitForResponse((response) => response.url().endsWith(`${warehouse.id}/stock`));
    await watch.start(COUNT_HEADING);
    await pages.startCount();
    await pages.begin(PETR, warehouse, chicken);
    await pages.field(chicken).fill('3,2');
    await pages.lookAgain();
    await sleep(LONGER_THAN_A_PAUSE_MS);
    await takePicture(page, 'S4, the count');
    expect(await watch.answered(), 'the page has asked what there is to be counted').toContain(sheetAddress(warehouse));
    expect(await watch.leaks()).toEqual([]);
    watch.stop();
  });

  await test.step('0.8 kg for 282.48 are missing', async () => {
    await pages.mainButton.tap();
    await pages.waitForBlock([new RegExp(CHICKEN), shownQuantity('3.2'), shownQuantity('4'), shownShortage('0.8', '282.48')]);
    await takePicture(page, 'S4, the result');
    // 3.2 x 353.10, and exactly 0.8 x 353.10 = 282.48 is gone.
    expect(await api.stock(warehouse)).toMatchObject([{ quantity: '3.2', cost: '1129.92', averagePrice: '353.1' }]);
  });
  errors.expectSilence();
});
