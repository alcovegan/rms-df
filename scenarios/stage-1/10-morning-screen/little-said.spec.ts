import { shareExchange } from '../../support/exchange.js';
import { test } from '../../support/fixtures.js';
import { take } from '../../support/kitchen-api.js';
import { expect, minutesTo, tradeOf, Venue, waitPastMidnight } from '../../support/morning-system.js';
import { findFreePort } from '../../support/ports.js';
import { Trade, type TradeDish } from '../../support/sales-system.js';
import { SmallIiko } from '../../support/small-iiko.js';
import { StockSystem } from '../../support/stock-system.js';

/** A till that does not say when its receipts were paid. RMS takes the moment of loading then, which is no round one. */
test.describe.configure({ mode: 'default', timeout: 120_000 });

const exchange = shareExchange();
let iiko: SmallIiko | undefined;

test.beforeAll(async () => {
  const { system, till, line } = exchange();
  iiko = new SmallIiko(await findFreePort(), till.access);
  await iiko.open();
  line.leadTo(iiko.url);
  const { exitCode, output } = await system.runCommand('group:create', 'M');
  expect(exitCode, output).toBe(0);
});
test.afterAll(() => iiko?.close());

test('an open shift whose receipts have no time names the dishes without a cost, and its sales can be opened', async () => {
  await waitPastMidnight();
  const { system, till } = exchange();
  const trade = new Trade(tradeOf(new StockSystem(system, till, {})).kitchen, {
    put: (...shifts) => iiko?.put(...shifts.map((shift) => ({ ...shift, hasNoCloseTimes: true }))),
    ids: () => Promise.reject(new Error('There is one shift')),
  });
  const venue = new Venue(trade);
  const { day } = await venue.api.morning();
  const shop = venue.shop();
  const oil = await shop.goods('l');
  const [bread, pasta] = [await shop.dish([take(oil, '1')]), shop.bareDish({ price: '520' })];
  const soup: TradeDish = { id: '', code: `чужое-${bread.code}`, name: 'Борщ из кассы', price: '380' };
  await shop.open([[oil, '10', '100']], minutesTo(shop, `${day}T09:00:00`));
  const at = minutesTo(shop, `${day}T12:00:00`);
  const open = venue.dayShift(shop, day, [shop.receipt(at, shop.line(bread, '1'), shop.line(soup, '2'), shop.line(pasta, '1'))], { closedAt: null });

  // Every time it grows it is loaded at another moment.
  for (const portions of ['1', '2', '3']) {
    const receipts = [...open.receipts, shop.receipt(at, shop.line(soup, portions))];
    await venue.sell(shop, { ...open, receipts });
    const { unknownCosts, openShiftCount } = await venue.shown();
    expect(openShiftCount).toBe(1);
    expect(Object.fromEntries(unknownCosts.map(({ problem, dishNames }) => [problem, dishNames]))).toEqual({ unmatched: [soup.name], no_recipe: [pasta.name] });
    const { count, sales } = await venue.api.sales(venue.id, day, soup);
    expect([count, sales.length]).toEqual([1, 1]);
    expect(await venue.api.sales(venue.id, day, bread), 'and the cost of a sale is found too').toMatchObject({ sales: [{ cost: '100' }] });
  }
});
