import { query } from '../../support/database.js';
import { attachOutputOnFailure } from '../../support/fixtures.js';
import { dayAfter } from '../../support/kitchen-api.js';
import { mappingOf } from '../../support/json.js';
import { MorningApi } from '../../support/morning-api.js';
import { createGroup, sellCaesar, startOwnSystem, tradeOf, Venue, waitPastMidnight } from '../../support/morning-system.js';
import { Shop } from '../../support/sales-system.js';
import { ShortagesApi } from '../../support/shortages-api.js';
import { expect, hours, Shelf, test } from '../../support/shortages-system.js';
import type { StockSystem } from '../../support/stock-system.js';
import { START_TIMEOUT_MS } from '../../support/system.js';

/** Everything that is missing anywhere, in a system of its own. The scenarios go one after the other, each goes on with the counts of the one before. */
test.describe.configure({ mode: 'serial', timeout: 120_000 });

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

const shortages = () => new ShortagesApi(running().api).shortages();

/** The whole answer of the morning, exactly as the server writes it, without the exchange with the till. */
async function wholeMorning(): Promise<object> {
  const { exchange: _exchange, ...rest } = mappingOf((await new MorningApi(running().api).ask()).body);
  return rest;
}

/** One litre of so much costs so much. The shelf is empty but for that. */
async function shelfWith(venue: Venue | undefined, price: string): Promise<{ readonly shelf: Shelf; readonly oil: Awaited<ReturnType<Shop['goods']>> }> {
  const trade = tradeOf(running());
  const shop = venue ? venue.shop() : new Shop(trade);
  if (!venue) query(trade.container, `update rms.warehouses set venue_id = null where id = '${shop.warehouse.id}'`);
  const oil = await shop.goods('l');
  await shop.open([[oil, '10', price]], hours(100));
  return { shelf: new Shelf(shop), oil };
}

test('a database without anything: nothing is missing, and nobody has ever counted', async () => {
  expect(await shortages()).toEqual({ cost: '0', lastCountAt: null, warehouses: [] });
  await createGroup(running());
  expect(await shortages(), 'an opening balance is no count').toEqual({ cost: '0', lastCountAt: null, warehouses: [] });
});

test('counted, and everything is there: only the moment is told, that of the latest count and not of the one recorded last', async () => {
  const { shelf, oil } = await shelfWith(undefined, '100');
  expect(await shortages(), 'an opening balance is no count').toEqual({ cost: '0', lastCountAt: null, warehouses: [] });
  await shelf.count([[oil, '10']], hours(50));
  await shelf.count([[oil, '10']], hours(70));
  expect(await shortages()).toEqual({ cost: '0', lastCountAt: shelf.shop.iso(hours(50)), warehouses: [] });
});

test('several warehouses, one of them without a venue: the largest money first, and all of it in one sum', async () => {
  const trade = tradeOf(running());
  const [center, station] = [new Venue(trade, { name: 'Центр' }), new Venue(trade, { name: 'Вокзал' })];
  const shelves = [await shelfWith(center, '100'), await shelfWith(station, '30'), await shelfWith(undefined, '70.5')];
  for (const { shelf, oil } of shelves) await shelf.count([[oil, '9']], hours(3));
  const [first, second, third] = shelves;
  if (!first || !second || !third) throw new Error('Three of them');

  const shown = await shortages();
  expect(shown.warehouses.map(({ warehouseId, venueName, cost }) => [warehouseId, venueName, cost])).toEqual([
    [first.shelf.shop.warehouse.id, 'Центр', '100'],
    [third.shelf.shop.warehouse.id, null, '70.5'],
    [second.shelf.shop.warehouse.id, 'Вокзал', '30'],
  ]);
  expect(shown, 'the shop that was opened last has the latest clock').toMatchObject({ cost: '200.5', lastCountAt: third.shelf.shop.iso(hours(3)) });
  for (const { shelf } of shelves) await shelf.check('each of them');

  await second.shelf.count([[second.oil, '2']], hours(1));
  const grown = await shortages();
  expect(grown.warehouses.map(({ warehouseId }) => warehouseId), 'seven more litres at the station').toEqual([second, first, third].map(({ shelf }) => shelf.shop.warehouse.id));
  expect(grown).toMatchObject({ cost: '410.5', lastCountAt: second.shelf.shop.iso(hours(1)) });

  for (const { shelf } of shelves) await shelf.review();
  expect(await shortages(), 'when somebody has counted last is still known').toEqual({ cost: '0', lastCountAt: second.shelf.shop.iso(hours(1)), warehouses: [] });
});

test('of two with the same money the name decides, for warehouses and for items', async () => {
  const shelves = [await shelfWith(undefined, '20'), await shelfWith(undefined, '20')];
  const names = ['Ясный склад', 'Большой склад'] as const;
  for (const [index, { shelf, oil }] of shelves.entries()) {
    const { shop } = shelf;
    query(shop.trade.container, `update rms.warehouses set name = '${names[index]}' where id = '${shop.warehouse.id}'`);
    const more = [await shop.goods('l'), await shop.goods('l')];
    for (const [place, item] of more.entries()) query(shop.trade.container, `update rms.stock_items set name = '${['Уксус', 'Анис'][place]} ${index}' where id = '${item.id}'`);
    await shop.open(more.map((item) => [item, '10', '20'] as const), hours(90));
    query(shop.trade.container, `update rms.stock_items set name = 'Масло ${index}' where id = '${oil.id}'`);
    await shelf.count([oil, ...more].map((item) => [item, '9'] as const), hours(2));
  }
  const { warehouses } = await shortages();
  expect(warehouses.map(({ warehouseName, items }) => [warehouseName, items.map(({ name }) => name)])).toEqual([
    ['Большой склад', ['Анис 1', 'Масло 1', 'Уксус 1']],
    ['Ясный склад', ['Анис 0', 'Масло 0', 'Уксус 0']],
  ]);
  for (const { shelf } of shelves) {
    const open = await shelf.api.of(shelf.shop.warehouse);
    await shelf.review();
    expect(open?.cost).toBe('60');
  }
});

test('S59 for the whole group: not a single character of the morning changes, neither after the count nor after the review', async () => {
  const trade = tradeOf(running());
  const venue = new Venue(trade, { name: 'Пробное' });
  const { day } = await new MorningApi(running().api).morning();
  const { shop, chicken } = await sellCaesar(venue, day, { openedAt: `${dayAfter(day, -40)}T10:00:00` });
  await venue.plan('13');
  const before = await wholeMorning();
  expect(before).toMatchObject({ group: { revenue: '4500', foodCost: '13.8', overspend: '34.655172414', deviation: '0.8', target: '13' } });

  const shelf = new Shelf(shop);
  await shelf.count([[chicken, '12.2']], 1);
  expect(JSON.stringify(await wholeMorning())).toBe(JSON.stringify(before));
  expect(await shortages()).toMatchObject({ cost: '282.4827586207', warehouses: [{ venueName: 'Пробное', cost: '282.4827586207' }] });

  await shelf.review();
  expect(JSON.stringify(await wholeMorning())).toBe(JSON.stringify(before));
  expect(await shortages()).toMatchObject({ cost: '0', warehouses: [] });
});
