import { query } from '../../support/database.js';
import { attachOutputOnFailure } from '../../support/fixtures.js';
import { dayAfter } from '../../support/kitchen-api.js';
import { MorningApi, SHOWN_DAYS } from '../../support/morning-api.js';
import { createGroup, expect, expectedGroup, minutesTo, simpleShop, startOwnSystem, test, tradeOf, Venue, waitPastMidnight } from '../../support/morning-system.js';
import { Shop } from '../../support/sales-system.js';
import { withGuest } from '../../support/sessions.js';
import { EXCHANGE_STATES } from '../../support/shifts-api.js';
import type { StockSystem } from '../../support/stock-system.js';
import { START_TIMEOUT_MS } from '../../support/system.js';

/** All venues together, in a system of their own. The scenarios go one after the other, each goes on with the shifts of the one before. */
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

const NOTHING = { state: 'calculated', shiftCount: 0, openShiftCount: 0, receiptCount: 0, revenue: null, comparedRevenue: null, cost: null, foodCost: null, revenueWithoutCost: null, overspend: null, deviation: null } as const;
const venues: Venue[] = [];

/** One portion costs 100. */
async function open(name: string, sold: readonly (readonly [day: string, portions: string, sum: string])[], percent?: string): Promise<Venue> {
  const trade = tradeOf(running());
  const venue = new Venue(trade, { name });
  venues.push(venue);
  const day = await yesterday();
  const { shop, dish } = await simpleShop(venue, day);
  await venue.sell(shop, ...sold.map(([on, portions, sum]) => venue.dayShift(shop, on, [shop.receipt(minutesTo(shop, `${on}T12:00:00`), shop.line(dish, portions, sum))])));
  if (percent !== undefined) await venue.plan(percent);
  return venue;
}

function api(): MorningApi {
  return new MorningApi(running().api);
}

async function yesterday(): Promise<string> {
  return (await api().morning()).day;
}

/** Every figure of the group and every day of its chart. */
async function check(message: string): Promise<void> {
  const morning = await api().morning();
  const { day, group, days } = morning;
  expect(group, message).toEqual(expectedGroup(venues, day));
  expect(days, `${message}: the chart`).toEqual(
    Array.from({ length: SHOWN_DAYS }, (_day, index) => {
      const on = dayAfter(day, index + 1 - SHOWN_DAYS);
      const { state, revenue, foodCost, revenueWithoutCost, overspend, target } = expectedGroup(venues, on);
      return { day: on, state, revenue, foodCost, revenueWithoutCost, overspend, target };
    }),
  );
  for (const venue of venues) await venue.check(message);
}

test('an empty database is a good morning too: no venue, and nothing is 0', async () => {
  // Somebody has to be signed in to ask, and leaves before the group is created.
  const [morning, { exchange }] = await withGuest(running().system.ports.server, async () => [await api().morning(), await running().shifts.read()] as const);
  expect(morning).toMatchObject({ group: { ...NOTHING, target: null }, venues: [] });
  expect(morning.unassigned.shiftCount).toBe(0);
  expect([null, '0']).toContain(morning.unassigned.revenue);
  expect(morning.days).toHaveLength(SHOWN_DAYS);
  for (const one of morning.days) expect(one).toMatchObject({ state: 'calculated', revenue: null, foodCost: null, overspend: null, target: null });
  expect(morning.comparedDay).toBe(dayAfter(morning.day, -7));
  expect(Object.keys(morning.exchange).toSorted(), 'as with the shifts').toEqual(Object.keys(exchange).toSorted());
  expect(EXCHANGE_STATES).toContain(morning.exchange['state']);

  await createGroup(running());
  const withGroup = await api().morning();
  expect(withGroup.group).toEqual({ ...NOTHING, target: null });
  expect(withGroup.venues.map(({ name, city, hasTill, target, brandNames }) => [name, city, hasTill, target, brandNames]), 'by name').toEqual([
    ['Кофейня на Садовой', 'Приозёрск', false, null, ['Лукошко Кофе']],
    ['Пицца на Речной', 'Приозёрск', true, null, ['Лукошко Пицца']],
    ['Суши на Речной', 'Приозёрск', false, null, ['Лукошко Суши']],
  ]);
});

test('an overspend and a saving are set against each other, and the target of the group follows the revenue', async () => {
  const day = await yesterday();
  // 300 of 1000 at 20 %: 100 too much. 100 of 3000 at 5.5 %: 65 less than planned.
  await open('Дорогое', [[day, '3', '1000'], [dayAfter(day, -7), '2', '800'], [dayAfter(day, -3), '1', '500']], '20');
  await open('Бережливое', [[day, '1', '3000'], [dayAfter(day, -3), '1', '100']], '5.5');
  expect((await api().morning()).group).toEqual({
    state: 'calculated',
    shiftCount: 2,
    openShiftCount: 0,
    receiptCount: 2,
    revenue: '4000',
    comparedRevenue: '800',
    cost: '400',
    foodCost: '10',
    revenueWithoutCost: '0',
    overspend: '35',
    // (1000 x 20 + 3000 x 5.5) / 4000 = 9.125
    target: '9.1',
    deviation: '0.9',
  });
  await check('two venues');
});

test('the largest overspend stands first, then the savings, and those about whom nothing can be said by name', async () => {
  const day = await yesterday();
  await open('Ясное', [[day, '9', '4200']], '20');
  await open('Без плана', [[day, '1', '400']]);
  expect((await api().morning()).venues.map(({ name }) => name)).toEqual(['Дорогое', 'Ясное', 'Бережливое', 'Без плана', 'Кофейня на Садовой', 'Пицца на Речной', 'Суши на Речной']);
  expect((await api().morning()).venues.slice(0, 4).map(({ overspend }) => overspend)).toEqual(['100', '60', '-65', null]);
});

test('a venue with revenue and without a target: the group has none, and the overspend is that of the others', async () => {
  const { group } = await api().morning();
  expect(group).toMatchObject({ revenue: '8600', target: null, deviation: null, overspend: '95' });
  await check('one without a target');
  const [, , , bare] = venues;
  await bare?.plan('25');
  expect((await api().morning()).group).toMatchObject({ overspend: '95', target: '15.2' });
  await check('now everybody has one');
});

test('a dish without a cost in one venue makes the group incomplete', async () => {
  const day = await yesterday();
  const venue = await open('Неполное', [[day, '1', '500']], '10');
  const [shop] = venue.shops;
  if (!shop) throw new Error('It has a till');
  const pasta = shop.bareDish({ price: '700' });
  await venue.sell(shop, ...shop.tillShifts, venue.dayShift(shop, day, [shop.receipt(minutesTo(shop, `${day}T18:00:00`), shop.line(pasta, '1'))], { openedAt: `${day}T17:00:00`, closedAt: null }));
  // The known 100 of 500 are 50 too much.
  expect((await api().morning()).group).toMatchObject({ revenueWithoutCost: '700', deviation: null, overspend: '145', openShiftCount: 1 });
  await check('incomplete');
});

test('shifts that belong to no venue are told apart and are in no sum', async () => {
  const day = await yesterday();
  const trade = tradeOf(running());
  const before = (await api().morning()).group;
  const lost = new Shop(trade, { isUnknown: true });
  const dish = lost.bareDish({ price: '1000' });
  const orphan = new Shop(trade);
  orphan.knows([dish]);
  query(trade.container, `update rms.warehouses set venue_id = null where id = '${orphan.warehouse.id}'`);
  const helper = new Venue(trade, { existing: { id: '', name: 'никакое' } });
  for (const [shop, days] of [[lost, [day, dayAfter(day, -1)]], [orphan, [day]]] as const) {
    await helper.sell(shop, ...days.map((on) => helper.dayShift(shop, on, [shop.receipt(minutesTo(shop, `${on}T12:00:00`), shop.line(dish, '2')), shop.receipt(minutesTo(shop, `${on}T13:00:00`), shop.line(dish, '1', '500.5'))])));
  }
  const morning = await api().morning();
  expect(morning.unassigned, 'an unknown till and a warehouse of the whole group').toEqual({ shiftCount: 2, revenue: '5001' });
  expect(morning.group).toEqual(before);
  await check('with lost shifts');
});
