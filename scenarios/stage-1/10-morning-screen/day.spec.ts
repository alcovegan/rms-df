import { query } from '../../support/database.js';
import { dayAfter, take } from '../../support/kitchen-api.js';
import { addRows } from '../../support/old-database.js';
import { expect, inShownKopecks, minutesTo, simpleShop, test, Venue } from '../../support/morning-system.js';

/** Which sales belong to yesterday, and what one venue has sold on several shifts, tills and warehouses. */
test.describe.configure({ mode: 'default', timeout: 120_000 });

test('all shifts of the accounting day count together, whatever till and warehouse they come from', async ({ venue, day }) => {
  const { shop, item, dish } = await simpleShop(venue, day);
  await venue.plan('20');
  const morningShift = venue.dayShift(shop, day, [shop.receipt(minutesTo(shop, `${day}T10:00:00`), shop.line(dish, '1'))], { closedAt: `${day}T15:00:00` });
  const eveningShift = venue.dayShift(shop, day, [shop.receipt(minutesTo(shop, `${day}T18:00:00`), shop.line(dish, '2')), shop.receipt(minutesTo(shop, `${day}T19:00:00`), shop.line(dish, '1', '400'))], { openedAt: `${day}T15:30:00` });
  await venue.sell(shop, morningShift, eveningShift);

  // Four portions for 100 each, 450 + 900 + 400 of revenue.
  expect(await venue.shown()).toMatchObject({ shiftCount: 2, openShiftCount: 0, receiptCount: 3, revenue: '1750', cost: '400', foodCost: '22.9', overspend: '50', deviation: '2.9' });
  await venue.check('two shifts of one till');

  // Another kitchen of the same venue: the same item in another warehouse at another price.
  const bar = venue.shop();
  bar.knows([dish], [{ ...item, kind: 'goods' }]);
  await bar.open([[item, '10', '300']], minutesTo(bar, `${dayAfter(day, -50)}T10:00:00`));
  bar.knows([], [], [{ id: '', dishId: dish.id, validFrom: '2020-01-01', output: '1', ingredients: [take(item, '1')] }]);
  await venue.sell(bar, venue.dayShift(bar, day, [bar.receipt(minutesTo(bar, `${day}T20:00:00`), bar.line(dish, '1'))]));

  expect(await venue.shown()).toMatchObject({ shiftCount: 3, receiptCount: 4, revenue: '2200', cost: '700', overspend: '260' });
  await venue.check('two warehouses');
  const shown = await venue.checkDay('two warehouses', day);
  expect(shown.items.map(({ stockItemId, quantity, cost, averagePrice }) => [stockItemId, quantity, cost, inShownKopecks(averagePrice)]), 'one row of an item, whatever warehouse it came from').toEqual([[item.id, '5', '700', '140.00']]);
  expect(shown.dishes, 'one row of a dish').toMatchObject([{ quantity: '5', sum: '2200', cost: '700' }]);
  const { sales } = await venue.api.sales(venue.id, day, dish);
  expect(sales.map(({ shiftId: _shiftId, ...sale }) => sale), 'the sales of all shifts').toEqual(venue.expectedSales(day, dish));
});

test('the night belongs to the day of its shift: a sale after midnight counts for yesterday, one of yesterday’s night does not', async ({ venue, day }) => {
  const { shop, dish } = await simpleShop(venue, day);
  await venue.plan('20');
  const today = dayAfter(day, 1);
  const before = dayAfter(day, -1);
  const lateOf = (accountingDay: string, next: string, portions: string) =>
    venue.dayShift(shop, accountingDay, [shop.receipt(minutesTo(shop, `${accountingDay}T21:00:00`), shop.line(dish, portions)), shop.receipt(minutesTo(shop, `${next}T00:00:01`), shop.line(dish, portions))], {
      openedAt: `${accountingDay}T18:00:00`,
      closedAt: `${next}T00:00:02`,
    });
  await venue.sell(shop, lateOf(before, day, '3'), lateOf(day, today, '1'));

  const shown = await venue.shown();
  expect(shown).toMatchObject({ shiftCount: 1, receiptCount: 2, revenue: '900', cost: '200' });
  expect(shown.days.slice(-2).map((one) => [one.day, one.revenue])).toEqual([[before, '2700'], [day, '900']]);
  await venue.check('two nights');
  await venue.checkDay('the night before', before);
  const { sales } = await venue.api.sales(venue.id, day, dish);
  expect(sales.map(({ soldAt }) => soldAt), 'both, the one after midnight above').toEqual(venue.expectedSales(day, dish).map(({ soldAt }) => soldAt));
  expect(sales).toHaveLength(2);
});

test('a shift that was opened before midnight for the next accounting day belongs to that day', async ({ venue, day }) => {
  const { shop, dish } = await simpleShop(venue, day);
  await venue.sell(
    shop,
    venue.dayShift(shop, day, [shop.receipt(minutesTo(shop, `${dayAfter(day, -1)}T23:50:00`), shop.line(dish, '1'))], { openedAt: `${dayAfter(day, -1)}T23:40:00`, closedAt: `${day}T06:00:00` }),
    venue.dayShift(shop, dayAfter(day, 1), [shop.receipt(minutesTo(shop, `${day}T23:50:00`), shop.line(dish, '5'))], { openedAt: `${day}T23:40:00`, closedAt: null }),
  );
  expect(await venue.shown()).toMatchObject({ shiftCount: 1, openShiftCount: 0, revenue: '450', cost: '100' });
  await venue.check('opened the evening before');
});

test('a shift that is still open counts, and it is said that there is one', async ({ venue, day }) => {
  const { shop, dish } = await simpleShop(venue, day);
  await venue.plan('20');
  const first = shop.receipt(minutesTo(shop, `${day}T12:00:00`), shop.line(dish, '2'));
  const open = venue.dayShift(shop, day, [first], { closedAt: null });
  await venue.sell(shop, open);
  expect(await venue.shown()).toMatchObject({ shiftCount: 1, openShiftCount: 1, revenue: '900', cost: '200', overspend: '20' });
  await venue.check('still open');

  await venue.sell(shop, { ...open, receipts: [first, shop.receipt(minutesTo(shop, `${day}T13:00:00`), shop.line(dish, '1'))], closedAt: `${day}T23:00:00` });
  expect(await venue.shown()).toMatchObject({ openShiftCount: 0, revenue: '1350', cost: '300' });
  await venue.check('closed');
});

test('the revenue is compared with the same weekday a week before, and only with that one', async ({ venue, day }) => {
  const { shop, dish } = await simpleShop(venue, day);
  const dayOfSale = (days: number, portions: string) => {
    const on = dayAfter(day, days);
    return venue.dayShift(shop, on, [shop.receipt(minutesTo(shop, `${on}T12:00:00`), shop.line(dish, portions))]);
  };
  await venue.sell(shop, dayOfSale(0, '10'), dayOfSale(-6, '1'), dayOfSale(-8, '2'));
  expect(await venue.shown(), 'nobody has worked on that day, and that is no zero').toMatchObject({ revenue: '4500', comparedRevenue: null });
  await venue.check('without a shift a week before');

  await venue.sell(shop, dayOfSale(-7, '8'), { ...dayOfSale(-7, '1'), openedAt: `${dayAfter(day, -7)}T09:30:00` });
  expect(await venue.shown()).toMatchObject({ revenue: '4500', comparedRevenue: '4050' });
  await venue.check('two shifts a week before');
  const earlier = await venue.checkDay('the week before by itself', dayAfter(day, -7));
  expect(earlier).toMatchObject({ revenue: '4050', comparedRevenue: null });
});

test('the chart has 28 days, those without a shift are empty, and older ones are gone', async ({ venue, day }) => {
  const { shop, dish } = await simpleShop(venue, day);
  await venue.plan('20');
  const days = [0, -1, -3, -13, -26, -27, -28];
  await venue.sell(shop, ...days.map((back, index) => venue.dayShift(shop, dayAfter(day, back), [shop.receipt(minutesTo(shop, `${dayAfter(day, back)}T12:00:00`), shop.line(dish, String(index + 1)))])));
  const { days: shown } = await venue.shown();
  expect(shown).toHaveLength(28);
  expect(shown.filter(({ revenue }) => revenue !== null).map((one) => [one.day, one.revenue])).toEqual([
    [dayAfter(day, -27), '2700'],
    [dayAfter(day, -26), '2250'],
    [dayAfter(day, -13), '1800'],
    [dayAfter(day, -3), '1350'],
    [dayAfter(day, -1), '900'],
    [day, '450'],
  ]);
  expect(shown.find((one) => one.day === dayAfter(day, -2))).toMatchObject({ revenue: null, foodCost: null, overspend: null });
  await venue.check('seven days');
});

test('without a shift there is no revenue, and that is not a revenue of 0', async ({ venue, day }) => {
  const { shop, dish } = await simpleShop(venue, day);
  await venue.plan('20');
  const nothing = { shiftCount: 0, openShiftCount: 0, receiptCount: 0, revenue: null, cost: null, foodCost: null, overspend: null, deviation: null };
  expect(await venue.shown()).toMatchObject({ hasTill: true, ...nothing, causes: [], unknownCosts: [] });
  await venue.check('nobody has worked');

  await venue.sell(shop, venue.dayShift(shop, day, [shop.receipt(minutesTo(shop, `${day}T12:00:00`), shop.line(dish, '2', '0'))]));
  expect(await venue.shown(), 'everything was given away').toMatchObject({ shiftCount: 1, receiptCount: 1, revenue: '0', cost: '200', foodCost: null, overspend: '200', deviation: null });
  await venue.check('given away');
});

test('a venue without a till says so, and so does one without a warehouse', async ({ venue, day, trade }) => {
  expect(await venue.shown()).toMatchObject({ hasTill: false, shiftCount: 0, revenue: null });
  await venue.check('without a warehouse');
  venue.shop({ isUnknown: true });
  expect(await venue.shown(), 'a warehouse alone sells nothing').toMatchObject({ hasTill: false });
  trade.pointOfSale(venue.shops[0]?.warehouse ?? { id: '', name: '' });
  expect(await venue.shown()).toMatchObject({ hasTill: true, revenue: null });
  expect(await venue.api.venueDay(venue.id, day)).toMatchObject({ shiftCount: 0, revenue: null, shifts: [], dishes: [], items: [] });
});

test('a sale belongs to the venue whose warehouse the till takes from', async ({ venue, day, trade }) => {
  const other = new Venue(trade);
  const { shop, dish } = await simpleShop(venue, day);
  await venue.sell(shop, venue.dayShift(shop, day, [shop.receipt(minutesTo(shop, `${day}T12:00:00`), shop.line(dish, '1'))]));
  expect(await other.shown()).toMatchObject({ hasTill: false, revenue: null });

  query(trade.container, `update rms.warehouses set venue_id = '${other.id}' where id = '${shop.warehouse.id}'`);
  expect(await venue.shown()).toMatchObject({ hasTill: false, revenue: null });
  expect(await other.shown()).toMatchObject({ hasTill: true, revenue: '450', cost: '100' });
});

test('any day up to today can be opened, also one long ago, and nothing else', async ({ venue, morning, day }) => {
  const { shop, dish } = await simpleShop(venue, day);
  const today = dayAfter(day, 1);
  const longAgo = dayAfter(day, -45);
  await venue.sell(shop, venue.dayShift(shop, today, [shop.receipt(minutesTo(shop, `${today}T00:00:01`), shop.line(dish, '1'))], { openedAt: `${today}T00:00:00`, closedAt: null }), venue.dayShift(shop, longAgo, [shop.receipt(minutesTo(shop, `${longAgo}T12:00:00`), shop.line(dish, '2'))]));

  expect(await venue.checkDay('today', today)).toMatchObject({ shiftCount: 1, openShiftCount: 1, revenue: '450' });
  expect(await venue.checkDay('long ago', longAgo)).toMatchObject({ revenue: '900', cost: '200' });
  expect(await venue.checkDay('nobody has worked', dayAfter(day, -200))).toMatchObject({ shiftCount: 0, revenue: null });

  const UNKNOWN = '01990000-0000-4000-8000-00000000dead';
  for (const ask of [(id: string, on: string) => morning.askDay(id, on), (id: string, on: string) => morning.askSales(id, on, dish)]) {
    expect(await ask(UNKNOWN, day)).toMatchObject({ status: 404, body: { error: 'not_found' } });
    for (const wrong of ['2026-02-30', 'yesterday', '2026-1-1', '20261225']) expect(await ask(venue.id, wrong), wrong).toMatchObject({ status: 400, body: { error: 'invalid_request' } });
    expect((await ask('7', day)).status, 'no id').toBe(400);
  }
});

test('the days from the year 2000 to today have a page, all others are refused like a day that is none', async ({ venue, morning, day }) => {
  const { dish } = await simpleShop(venue, day);
  for (const ask of [(on: string) => morning.askDay(venue.id, on), (on: string) => morning.askSales(venue.id, on, dish)]) {
    for (const first of ['2000-01-01', dayAfter(day, 1)]) expect((await ask(first)).status, first).toBe(200);
    for (const outside of ['1999-12-31', '0001-01-02', '0001-01-01', dayAfter(day, 2), '9999-12-31']) {
      expect.soft(await ask(outside), outside).toMatchObject({ status: 400, body: { error: 'invalid_request' } });
    }
  }
  expect(await morning.venueDay(venue.id, '2000-01-01')).toMatchObject({ shiftCount: 0, revenue: null, comparedRevenue: null });
});

test('the brands of a venue are those that work there: neither one that has ended nor one that begins later', async ({ venue, day, trade }) => {
  const works = (brandName: string, startsOn: string, endsOn: string | null) =>
    addRows(trade.container, 'rms.venue_brands', [{ venue_id: venue.id, brand_id: query(trade.container, `select id from rms.brands where name = '${brandName}'`), starts_on: startsOn, ends_on: endsOn }]);
  works('Лукошко Суши', dayAfter(day, -300), dayAfter(day, -10));
  works('Лукошко Кофе', dayAfter(day, 30), null);
  expect((await venue.shown()).brandNames).toEqual(['Лукошко Пицца']);
  works('Лукошко Кофе', dayAfter(day, -300), dayAfter(day, 20));
  expect((await venue.shown()).brandNames, 'its end is known, but it still works').toEqual(['Лукошко Кофе', 'Лукошко Пицца']);
});
