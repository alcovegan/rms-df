import { query } from '../../support/database.js';
import { dayAfter, take } from '../../support/kitchen-api.js';
import { minutesTo } from '../../support/morning-system.js';
import { Shop } from '../../support/sales-system.js';
import { Desk, expect, strangeDish, test } from '../../support/to-deal-with-system.js';

/** The till sells something that nobody has matched: which dishes, how many portions and for how much, one row for each till. */
test.describe.configure({ mode: 'default', timeout: 150_000 });

test('14 portions of a dish that RMS does not know, for 6 860', async ({ venue }) => {
  const day = await new Desk(venue.shop()).today();
  const shop = venue.shop();
  const desk = new Desk(shop);
  const tomYum = strangeDish('Том-ям');
  const yesterday = dayAfter(day, -1);
  await venue.sell(shop, venue.dayShift(shop, yesterday, [
    shop.receipt(minutesTo(shop, `${yesterday}T13:00:00`), shop.line({ ...tomYum, id: '', price: '490' }, '10')),
    shop.receipt(minutesTo(shop, `${yesterday}T19:00:00`), shop.line({ ...tomYum, id: '', price: '490' }, '4')),
  ]));
  await desk.check('fourteen portions');
  expect(await desk.shown()).toEqual({
    priceRises: [],
    belowZero: [],
    unknownDishes: [{ pointOfSaleName: shop.point.name, venueId: venue.id, venueName: venue.name, dishes: [{ dishCode: tomYum.code, dishName: tomYum.name, quantity: '14', sum: '6860' }], sum: '6860', lastDay: yesterday }],
  });
});

test('several dishes of several days are one row: the names by revenue, and the last day of all of them', async ({ venue }) => {
  const shop = venue.shop();
  const desk = new Desk(shop);
  const today = await desk.today();
  const [many, dear, cheap] = [strangeDish('Компот'), strangeDish('Стейк'), strangeDish('Чай')];
  const sold = (daysAgo: number, ...lines: readonly (readonly [typeof many, string, string])[]) => {
    const day = dayAfter(today, -daysAgo);
    return venue.dayShift(shop, day, [shop.receipt(minutesTo(shop, `${day}T13:00:00`), ...lines.map(([{ code, name }, quantity, sum]) => ({ dishCode: code, dishName: name, quantity, sum })))]);
  };
  await venue.sell(shop, sold(5, [many, '30', '900'], [dear, '1', '1500']), sold(3, [dear, '1', '1400.5'], [cheap, '2', '99.5']), sold(9, [cheap, '1', '50']));
  const [row] = (await desk.shown()).unknownDishes;
  expect(row?.dishes.map(({ dishName, quantity, sum }) => [dishName, quantity, sum])).toEqual([[dear.name, '2', '2900.5'], [many.name, '30', '900'], [cheap.name, '3', '149.5']]);
  expect(row).toMatchObject({ sum: '3950', lastDay: dayAfter(today, -3) });
  await desk.check('three dishes on three days');
});

test('a matched dish goes by itself, the others stay, and then the row goes too', async ({ desk }) => {
  const { shop } = desk;
  const oil = await shop.goods('l');
  const known = await shop.dish([take(oil, '0.1')]);
  await shop.open([[oil, '10', '100']], 600);
  const [soup, tea] = [strangeDish('Суп'), strangeDish('Чай')];
  const line = ({ code, name }: typeof soup, sum: string) => ({ dishCode: code, dishName: name, quantity: '1', sum });
  await shop.sell(shop.shift([shop.receipt(300, line(soup, '300'), line(tea, '120'), shop.line(known, '1'))]));
  await desk.check('two of three are unknown');
  desk.match(soup, known);
  await desk.check('the soup was matched');
  expect((await desk.shown()).unknownDishes[0]?.dishes.map(({ dishCode }) => dishCode)).toEqual([tea.code]);
  desk.match(tea, known);
  await desk.expectNothing('and the tea');
});

test('a dish that RMS knows is not among them, whatever else it lacks', async ({ desk }) => {
  const { shop } = desk;
  const [withoutRecipe, withoutPrice] = [shop.bareDish(), await shop.dish([take(await shop.goods(), '0.1')])];
  await shop.sell(shop.shift([shop.receipt(300, shop.line(withoutRecipe, '1'), shop.line(withoutPrice, '1'))]));
  await desk.expectNothing('without a recipe, and without a price');
});

test('a dish that was given away for nothing is unknown all the same, and stands behind those with money', async ({ desk }) => {
  const { shop } = desk;
  const [present, tea] = [strangeDish('Комплимент'), strangeDish('Чай')];
  const line = ({ code, name }: typeof tea, quantity: string, sum: string) => ({ dishCode: code, dishName: name, quantity, sum });
  await shop.sell(shop.shift([shop.receipt(300, line(present, '3', '0'))]));
  expect((await desk.shown()).unknownDishes).toMatchObject([{ sum: '0', dishes: [{ dishCode: present.code, quantity: '3', sum: '0' }] }]);
  await desk.check('three portions for nothing');
  await shop.sell(shop.shift([shop.receipt(200, line(tea, '1', '120'))]));
  await desk.check('and a tea');
  expect((await desk.shown()).unknownDishes[0]?.dishes.map(({ dishCode }) => dishCode)).toEqual([tea.code, present.code]);
});

test('two tills of one venue have a row each', async ({ venue }) => {
  const desks = [new Desk(venue.shop()), new Desk(venue.shop())];
  const dish = strangeDish();
  for (const [index, { shop }] of desks.entries()) await shop.put(shop.shift([shop.receipt(300, { dishCode: dish.code, dishName: dish.name, quantity: '1', sum: String(100 + index) })]));
  const shifts = desks.flatMap(({ shop }) => shop.tillShifts);
  await venue.trade.till.put(...shifts);
  for (const { shop } of desks) await shop.costsOf(shop.tillShifts[0]?.number ?? 0);
  for (const [index, desk] of desks.entries()) {
    expect((await desk.shown()).unknownDishes, 'the same dish in both').toMatchObject([{ venueId: venue.id, sum: String(100 + index) }]);
    await desk.check(`till ${index + 1}`);
  }
});

test('a till that RMS does not know has a row too, and two of them are not thrown together', async ({ trade, morning: _morning }) => {
  const desks = [new Desk(new Shop(trade, { isUnknown: true })), new Desk(new Shop(trade, { isUnknown: true }))];
  const dishes = [strangeDish('Плов'), strangeDish('Лагман')];
  for (const [index, desk] of desks.entries()) {
    const { code = '', name = '' } = dishes[index] ?? {};
    desk.sells({ code, name });
    await desk.shop.put(desk.shop.shift([desk.shop.receipt(300, { dishCode: code, dishName: name, quantity: '2', sum: '700' })]));
  }
  await trade.till.put(...desks.flatMap(({ shop }) => shop.tillShifts));
  for (const [index, desk] of desks.entries()) {
    await desk.shop.costsOf(desk.shop.tillShifts[0]?.number ?? 0);
    await desk.check(`unknown till ${index + 1}`);
    expect((await desk.shown()).unknownDishes).toMatchObject([{ pointOfSaleName: null, venueId: null, venueName: null, sum: '700', dishes: [{ dishName: dishes[index]?.name }] }]);
  }
});

test('a till whose warehouse belongs to no venue is named without one', async ({ desk, trade }) => {
  const { shop } = desk;
  query(trade.container, `update rms.warehouses set venue_id = null where id = '${shop.warehouse.id}'`);
  const { code, name } = strangeDish();
  await shop.sell(shop.shift([shop.receipt(300, { dishCode: code, dishName: name, quantity: '1', sum: '250' })]));
  expect((await desk.shown()).unknownDishes).toMatchObject([{ pointOfSaleName: shop.point.name, venueId: null, venueName: null, sum: '250' }]);
  await desk.check('without a venue');
});

test('28 days, today among them: the first of them counts, the day before it does not', async ({ venue }) => {
  const [desk, older] = [new Desk(venue.shop()), new Desk(venue.shop())];
  const today = await desk.today();
  const dish = strangeDish();
  const shiftOf = ({ shop }: Desk, daysAgo: number, sum: string) => {
    const day = dayAfter(today, -daysAgo);
    return venue.dayShift(shop, day, [shop.receipt(minutesTo(shop, `${day}T13:00:00`), { dishCode: dish.code, dishName: dish.name, quantity: '1', sum })]);
  };
  await desk.shop.put(shiftOf(desk, 28, '500'), shiftOf(desk, 27, '70'));
  await older.shop.put(shiftOf(older, 28, '900'));
  await venue.trade.till.put(...desk.shop.tillShifts, ...older.shop.tillShifts);
  for (const { shop } of [desk, older]) await venue.settle(shop);
  expect((await desk.shown()).unknownDishes).toMatchObject([{ sum: '70', lastDay: dayAfter(today, -27) }]);
  await desk.check('only what is in the 28 days is added up');
  await older.expectNothing('nothing else was sold there');
});

test('the shift of today counts while it is open, and only its version in force', async ({ desk }) => {
  const { shop } = desk;
  const today = await desk.today();
  const { code, name } = strangeDish();
  const line = (quantity: string, sum: string) => ({ dishCode: code, dishName: name, quantity, sum });
  const open = shop.shift([shop.receipt(0, line('1', '300'))], { accountingDay: today, openedAt: shop.local(1), closedAt: null });
  await shop.sell(open);
  expect((await desk.shown()).unknownDishes).toMatchObject([{ sum: '300', lastDay: today }]);
  const closed = { ...open, closedAt: shop.local(0), receipts: [{ ...open.receipts[0], number: 1, lines: [line('3', '900')] }] };
  await shop.sell(closed);
  await desk.check('three portions, not four');
  await shop.sell({ ...closed, receipts: [{ ...closed.receipts[0], number: 1, lines: [line('2', '600')] }] });
  expect((await desk.shown()).unknownDishes, 'the till has corrected a closed shift').toMatchObject([{ sum: '600', dishes: [{ quantity: '2' }] }]);
  await desk.check('two portions, and not three more of the version before');
  const other = shop.bareDish();
  await shop.sell({ ...closed, receipts: [{ ...closed.receipts[0], number: 1, lines: [shop.line(other, '1')] }] });
  await desk.expectNothing('and once more: it was another dish');
});
