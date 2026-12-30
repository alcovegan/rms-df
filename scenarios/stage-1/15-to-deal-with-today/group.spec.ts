import { query } from '../../support/database.js';
import { attachOutputOnFailure } from '../../support/fixtures.js';
import { mappingOf } from '../../support/json.js';
import { dayAfter, take } from '../../support/kitchen-api.js';
import { MorningApi } from '../../support/morning-api.js';
import { createGroup, minutesTo, sellCaesar, startOwnSystem, tradeOf, Venue, waitPastMidnight } from '../../support/morning-system.js';
import { Shop } from '../../support/sales-system.js';
import { SHORTAGES } from '../../support/shortages-api.js';
import { Shelf } from '../../support/shortages-system.js';
import type { StockSystem } from '../../support/stock-system.js';
import { START_TIMEOUT_MS } from '../../support/system.js';
import { type ToDealWith, ToDealWithApi } from '../../support/to-deal-with-api.js';
import { Desk, expect, strangeDish, test } from '../../support/to-deal-with-system.js';

/** Everything that there is to deal with anywhere, in a system of its own. The scenarios go one after the other, each goes on with the group of the one before. */
test.describe.configure({ mode: 'serial', timeout: 150_000 });

let own: StockSystem | undefined;
test.beforeAll(async ({ checkout }) => {
  test.setTimeout(START_TIMEOUT_MS);
  await waitPastMidnight();
  own = await startOwnSystem(checkout);
});
test.afterEach(async ({}, testInfo) => {
  if (own) await attachOutputOnFailure(testInfo, own.system);
});
test.afterAll(() => own?.system.destroy());

function running(): StockSystem {
  if (!own) throw new Error('The system of this file has not been started');
  return own;
}

const NOTHING: ToDealWith = { priceRises: [], belowZero: [], unknownDishes: [] };
const all = () => new ToDealWithApi(running().api).toDealWith();

function rename(table: 'warehouses' | 'stock_items', { id }: { readonly id: string }, name: string): void {
  query(running().container, `update rms.${table} set name = '${name}' where id = '${id}'`);
}

/** The whole answers of the morning and of the shortages, exactly as the server writes them, without the exchange with the till. */
async function otherAnswers(venue: Venue, day: string): Promise<string> {
  const { api } = running();
  const { exchange: _exchange, ...morning } = mappingOf((await new MorningApi(api).ask()).body);
  const answers = [morning, (await api.ask(`/api/venues/${venue.id}/days/${day}`)).body, (await api.ask(SHORTAGES)).body];
  return JSON.stringify(answers);
}

test('a database without anything, and a group without a document: there is nothing to deal with', async () => {
  expect(await all()).toEqual(NOTHING);
  await createGroup(running());
  expect(await all()).toEqual(NOTHING);
});

test('shortages have a card of their own: a day with a sale, an overspend and a shortage gives nothing to this list', async () => {
  const trade = tradeOf(running());
  const venue = new Venue(trade, { name: 'Первое' });
  const { day } = await new MorningApi(running().api).morning();
  const { shop, chicken } = await sellCaesar(venue, day, { openedAt: `${dayAfter(day, -40)}T10:00:00` });
  await venue.plan('13');
  const shelf = new Shelf(shop);
  await shelf.count([[chicken, '12.2']], 1);
  expect((await shelf.shown(chicken)).quantity).toBe('0.8');
  expect(await all(), 'neither the shortage nor the 360 after the opening balance at 340').toEqual(NOTHING);
});

test('several of each kind: money goes from the largest down, what is below zero goes by name', async () => {
  const trade = tradeOf(running());
  const [first, second] = [new Desk(new Venue(trade, { name: 'Центр' }).shop()), new Desk(new Venue(trade, { name: 'Вокзал' }).shop())];
  const common = new Desk(new Shop(trade));
  query(trade.container, `update rms.warehouses set venue_id = null where id = '${common.shop.warehouse.id}'`);

  const [oil, salt, rice] = [await first.item(['100', '120'], '10', 'l'), await second.item(['100', '150']), await common.item(['100', '130'])];
  const [anise, vinegar, milk] = [await second.shop.goods(), await first.shop.goods('l'), await common.shop.goods('l')];
  for (const [item, name] of [[anise, 'Анис'], [vinegar, 'Уксус'], [milk, 'Молоко']] as const) rename('stock_items', item, name);
  for (const [{ shop }, item, portions] of [[first, vinegar, '3'], [second, anise, '9'], [common, milk, '5']] as const) {
    const dish = await shop.dish([take(item, '1')]);
    await shop.open([[item, '1', '10']], 600);
    const { code, name } = strangeDish();
    await shop.put(shop.shift([shop.receipt(300, shop.line(dish, portions), { dishCode: code, dishName: name, quantity: portions, sum: `${portions}00` })]));
  }
  await trade.till.put(...[first, second, common].flatMap(({ shop }) => shop.tillShifts));
  for (const { shop } of [first, second, common]) await shop.costsOf(shop.tillShifts[0]?.number ?? 0);

  await expect.poll(async () => (await all()).unknownDishes.map(({ venueName, sum }) => [venueName, sum])).toEqual([['Вокзал', '900'], [null, '500'], ['Центр', '300']]);
  const { priceRises, belowZero } = await all();
  expect(priceRises.map(({ stockItemId, venueName, extraCost }) => [stockItemId, venueName, Number(extraCost)])).toEqual([[salt.id, 'Вокзал', 500], [rice.id, null, 300], [oil.id, 'Центр', 200]]);
  expect(belowZero.map(({ name, venueName, quantity }) => [name, venueName, quantity])).toEqual([['Анис', 'Вокзал', '-8'], ['Молоко', null, '-4'], ['Уксус', 'Центр', '-2']]);
  // 200 more here: now it is the largest.
  await first.shop.receive([[oil, '20', '120']], 10);
  expect((await all()).priceRises.map(({ stockItemId }) => stockItemId)).toEqual([oil.id, salt.id, rice.id]);
});

test('nothing of the morning, of the day of a venue and of the shortages changes by a single character, neither by a rise nor by its review', async () => {
  const trade = tradeOf(running());
  const venue = new Venue(trade, { name: 'Пробное' });
  const { day } = await new MorningApi(running().api).morning();
  const desk = new Desk(venue.shop());
  const { shop } = desk;
  const oil = await shop.goods('l');
  const dish = await shop.dish([take(oil, '0.1')]);
  await shop.receive([[oil, '10', '100']], minutesTo(shop, `${dayAfter(day, -3)}T10:00:00`));
  await venue.sell(shop, venue.dayShift(shop, day, [shop.receipt(minutesTo(shop, `${day}T13:00:00`), shop.line(dish, '2'))]));
  const before = await otherAnswers(venue, day);
  expect(before).toContain('Пробное');

  await shop.receive([[oil, '10', '120']], 1);
  await desk.check('dearer since a minute ago');
  expect((await desk.shown()).priceRises).toHaveLength(1);
  expect(await otherAnswers(venue, day)).toBe(before);
  await desk.review();
  await desk.expectNothing('reviewed');
  expect(await otherAnswers(venue, day)).toBe(before);
});
