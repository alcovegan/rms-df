import { query } from '../../support/database.js';
import { allDigits, fraction, sumOf } from '../../support/exact-morning.js';
import { dayAfter, take } from '../../support/kitchen-api.js';
import { expect, inShownKopecks, minutesTo, sellCaesar, simpleShop, test } from '../../support/morning-system.js';
import type { TradeDish } from '../../support/sales-system.js';
import { PETR } from '../../support/stock-system.js';

/** Every figure of a day opens: to the dishes and their sales, and to the items and what has brought them. */
test.describe.configure({ mode: 'default', timeout: 120_000 });

const total = (amounts: readonly (string | null)[]) => allDigits(sumOf(amounts.map((amount) => fraction(String(amount)))));

test('dishes, items and shifts add up to the figures of the day', async ({ venue, day, trade }) => {
  const shop = venue.shop();
  const [oil, flour, eggs, sauce] = [await shop.goods('l'), await shop.goods(), await shop.goods('piece'), await shop.preparation()];
  const recipe = await trade.kitchen.recipe(sauce, '3', [take(oil, '1'), take(eggs, '7')]);
  const [bread, cake, salad] = [await shop.dish([take(flour, '0.35')], { price: '80' }), await shop.dish([take(flour, '0.2'), take(eggs, '3')], { price: '390.5', output: '3' }), await shop.dish([take(sauce, '0.07'), take(oil, '0.011')], { price: '310' })];
  const at = (back: number, time: string) => minutesTo(shop, `${dayAfter(day, back)}T${time}`);
  await shop.open([[oil, '10', '251.13'], [flour, '30', '47.9'], [eggs, '100', '11.7']], at(-40, '10:00:00'));
  await shop.cook(recipe, '7.1', at(-3, '10:00:00'));
  await shop.receive([[oil, '3.3', '277.77'], [flour, '7', '51.03']], at(0, '13:00:00'));
  const receipts = (hours: readonly number[]) => hours.map((hour) => shop.receipt(at(0, `${hour}:10:00`), shop.line(bread, '3'), shop.line(cake, '1'), shop.line(salad, '2')));
  await venue.sell(shop, venue.dayShift(shop, day, receipts([10, 11, 12]), { closedAt: `${day}T13:30:00` }), venue.dayShift(shop, day, receipts([14, 15, 16, 17]), { openedAt: `${day}T13:40:00` }));
  await venue.plan('17.5');

  await venue.check('three dishes on two shifts');
  const shown = await venue.api.venueDay(venue.id, day);
  expect(total(shown.dishes.map(({ cost }) => cost)), 'the dishes').toBe(shown.cost);
  expect(total(shown.dishes.map(({ overspend }) => overspend)), 'their overspends').toBe(shown.overspend);
  expect(total(shown.items.map(({ cost }) => cost)), 'the items').toBe(shown.cost);
  expect(total(shown.shifts.map((shift) => shift.total)), 'the shifts').toBe(shown.revenue);
  expect(shown.items.map(({ cost }) => Number(cost)), 'the largest cost first').toEqual(shown.items.map(({ cost }) => Number(cost)).toSorted((one, other) => other - one));
  expect(shown.dishes.map(({ sum }) => Number(sum)), 'the largest sum first').toEqual(shown.dishes.map(({ sum }) => Number(sum)).toSorted((one, other) => other - one));
  for (const dish of [bread, cake, salad]) {
    const { count, sales } = await venue.api.sales(venue.id, day, dish);
    const row = shown.dishes.find(({ dishCode }) => dishCode === dish.code);
    expect(count).toBe(7);
    expect([total(sales.map(({ quantity }) => quantity)), total(sales.map(({ sum }) => sum)), total(sales.map(({ cost }) => cost))], 'the sales are those of the row').toEqual([row?.quantity, row?.sum, row?.cost]);
    expect(sales.map(({ shiftId: _shiftId, ...sale }) => sale)).toEqual(venue.expectedSales(day, dish));
  }
});

test('the documents of an item: the newest first, prices in force, nothing from after its last sale and no counts', async ({ venue, day, stock }) => {
  const { shop, item, dish } = await simpleShop(venue, day);
  const at = (back: number, time: string) => minutesTo(shop, `${dayAfter(day, back)}T${time}`);
  const early = await shop.receive([[item, '5', '90']], at(-3, '10:00:00'));
  await venue.sell(shop, venue.dayShift(shop, day, [shop.receipt(at(0, '12:00:00'), shop.line(dish, '1')), shop.receipt(at(0, '15:00:00'), shop.line(dish, '1'))]));
  const same = await shop.receive([[item, '6', '110']], at(0, '15:00:00'));
  await shop.receive([[item, '7', '120']], at(0, '15:00:01'));
  await shop.count([[item, '1000']], at(0, '11:00:00'), await stock.user(PETR));
  await shop.correct('goods_receipt', early, { 1: '95.5' });
  await venue.check('four documents and a count');

  const documentsOf = async () => (await venue.api.venueDay(venue.id, day)).items[0];
  const shown = await documentsOf();
  expect(shown?.documents.map(({ id, kind, quantity, price }) => [id, kind, quantity, price])).toEqual(venue.expectedDocuments(shop, day, item).map(({ id, kind, quantity, price }) => [id, kind, quantity, price]));
  expect(shown?.documents.map(({ quantity, price }) => [quantity, price]), 'by hand').toEqual([['6', '110'], ['5', '95.5'], ['1000', '100']]);
  expect(shown?.documents[0]?.id, 'one of the very moment of the sale was there before it').toBe(same);
  expect(shown?.hasEarlierDocuments).toBe(false);
});

test('at most ten documents of an item are shown, and it is said that there are earlier ones', async ({ venue, day }) => {
  const { shop, item, dish } = await simpleShop(venue, day);
  const receive = (index: number) => shop.receive([[item, String(index), '100']], minutesTo(shop, `${dayAfter(day, -20 + index)}T10:00:00`));
  for (let index = 1; index <= 9; index += 1) await receive(index);
  await venue.sell(shop, venue.dayShift(shop, day, [shop.receipt(minutesTo(shop, `${day}T12:00:00`), shop.line(dish, '1'))]));
  const itemOf = async () => (await venue.api.venueDay(venue.id, day)).items[0];
  expect(await itemOf(), 'nine and the opening balance').toMatchObject({ hasEarlierDocuments: false });
  expect((await itemOf())?.documents).toHaveLength(10);

  await receive(10);

  const shown = await itemOf();
  expect(shown?.documents.map(({ quantity }) => quantity)).toEqual(['10', '9', '8', '7', '6', '5', '4', '3', '2', '1']);
  expect(shown?.hasEarlierDocuments, 'the opening balance does not fit in').toBe(true);
});

test('a preparation shows its cookings with what went into them, and the price of a cooking is not written by anybody', async ({ venue, day, trade }) => {
  const shop = venue.shop();
  const [oil, garlic, sauce] = [await shop.goods('l'), await shop.goods(), await shop.preparation()];
  const recipe = await trade.kitchen.recipe(sauce, '2', [take(oil, '1.5'), take(garlic, '0.1')]);
  const dish = await shop.dish([take(sauce, '0.1')]);
  const at = (back: number, time: string) => minutesTo(shop, `${dayAfter(day, back)}T${time}`);
  await shop.open([[oil, '10', '100'], [garlic, '1', '200'], [sauce, '1', '90']], at(-40, '10:00:00'));
  const cooked = await shop.cook(recipe, '3', at(-1, '10:00:00'));
  await venue.sell(shop, venue.dayShift(shop, day, [shop.receipt(at(0, '12:00:00'), shop.line(dish, '5'))]));

  const { items } = await venue.api.venueDay(venue.id, day);
  expect(items, 'the oil in it is not taken a second time').toHaveLength(1);
  expect(items[0]).toMatchObject({ stockItemId: sauce.id, kind: 'preparation', quantity: '0.5', documents: [{ id: cooked, kind: 'cooking', quantity: '3', price: null }, { kind: 'stocktake', quantity: '1', price: '90', ingredients: [] }] });
  expect(items[0]?.documents[0]?.ingredients.toSorted((one, other) => (one.unit < other.unit ? -1 : 1))).toEqual([
    { name: garlic.name, unit: 'kg', quantity: '0.15' },
    { name: oil.name, unit: 'l', quantity: '2.25' },
  ]);
  // 2.25 l for 225 and 0.15 kg for 30, together with 1 kg for 90: 345 for 4 kg.
  expect(inShownKopecks(items[0]?.averagePrice ?? '')).toBe('86.25');
  await venue.check('a sauce');
});

test('an item from two warehouses shows the documents of both', async ({ venue, day }) => {
  const { shop: kitchen, item, dish } = await simpleShop(venue, day);
  const bar = venue.shop();
  bar.knows([dish], [{ ...item, kind: 'goods' }], [{ id: '', dishId: dish.id, validFrom: '2020-01-01', output: '1', ingredients: [take(item, '1')] }]);
  const atBar = await bar.open([[item, '10', '300']], minutesTo(bar, `${dayAfter(day, -5)}T10:00:00`));
  const unused = await venue.shop().open([[item, '10', '999']], minutesTo(bar, `${dayAfter(day, -4)}T10:00:00`));
  for (const shop of [kitchen, bar]) await venue.sell(shop, venue.dayShift(shop, day, [shop.receipt(minutesTo(shop, `${day}T12:00:00`), shop.line(dish, '1'))]));
  const { items } = await venue.api.venueDay(venue.id, day);
  expect(items).toMatchObject([{ quantity: '2', cost: '400' }]);
  expect(items[0]?.documents.map(({ price }) => price)).toEqual(['300', '100']);
  expect(items[0]?.documents[0]?.id).toBe(atBar);
  expect(items[0]?.documents.map(({ id }) => id), 'nothing was sold from the third one').not.toContain(unused);
});

test.describe('the sales of a dish', () => {
  test('equal dishes of receipts at one moment are one sale with both numbers, and receipts without a number have none', async ({ venue, day }) => {
    const { shop, dish } = await simpleShop(venue, day);
    const at = (time: string) => minutesTo(shop, `${day}T${time}`);
    const together = [shop.receipt(at('12:00:00'), shop.line(dish, '1')), shop.receipt(at('12:00:00'), shop.line(dish, '2'))];
    const unnumbered = { ...shop.receipt(at('14:00:00'), shop.line(dish, '4')), number: null };
    await venue.sell(shop, venue.dayShift(shop, day, [...together, shop.receipt(at('13:00:00'), shop.line(dish, '1'), shop.line(dish, '1')), unnumbered]));
    const { count, sales } = await venue.api.sales(venue.id, day, dish);
    expect(count).toBe(3);
    expect(sales.map(({ receiptNumbers, quantity, cost }) => [receiptNumbers, quantity, cost])).toEqual([[[], '4', '400'], [[4], '2', '200'], [[1, 2], '3', '300']]);
    expect(sales.map(({ shiftId: _shiftId, ...sale }) => sale)).toEqual(venue.expectedSales(day, dish));
    await venue.check('three sales of four receipts');
  });

  test('all are counted, the newest 200 are shown', async ({ venue, day }) => {
    const { shop, dish } = await simpleShop(venue, day);
    const receipts = Array.from({ length: 203 }, (_receipt, index) => shop.receipt(minutesTo(shop, `${day}T${new Date(36_000_000 + index * 60_000).toISOString().slice(11, 19)}`), shop.line(dish, '1')));
    await venue.sell(shop, venue.dayShift(shop, day, receipts));
    const { count, sales } = await venue.api.sales(venue.id, day, dish);
    expect([count, sales.length]).toEqual([203, 200]);
    expect(sales.map(({ shiftId: _shiftId, ...sale }) => sale)).toEqual(venue.expectedSales(day, dish).slice(0, 200));
  });

  test('a dish that was renamed in the till has a row and sales for every name, and nobody else’s sales come in', async ({ venue, day }) => {
    const { shop, dish } = await simpleShop(venue, day);
    const other = await shop.dish([take((await shop.goods()), '1')]);
    const renamed: TradeDish = { ...dish, name: 'Хлеб по-новому, 100% зерно & соль + вода' };
    const at = (time: string) => minutesTo(shop, `${day}T${time}`);
    await venue.sell(shop, venue.dayShift(shop, day, [shop.receipt(at('12:00:00'), shop.line(dish, '1'), shop.line(other, '7')), shop.receipt(at('13:00:00'), shop.line(renamed, '2'))]));
    const { dishes } = await venue.api.venueDay(venue.id, day);
    expect(dishes.filter(({ dishCode }) => dishCode === dish.code).map(({ dishName, quantity, cost }) => [dishName, quantity, cost])).toEqual([[renamed.name, '2', '200'], [dish.name, '1', '100']]);
    expect(await venue.api.sales(venue.id, day, renamed)).toMatchObject({ count: 1, sales: [{ quantity: '2', cost: '200' }] });
    expect(await venue.api.sales(venue.id, day, dish)).toMatchObject({ count: 1, sales: [{ quantity: '1', cost: '100' }] });
    expect(await venue.api.sales(venue.id, day, { code: dish.code, name: 'Такого не было' })).toEqual({ count: 0, sales: [] });
  });

  test('a dish that the till names without a code, or not at all, opens too', async ({ venue, day, trade }) => {
    const shop = venue.shop();
    // RMS does not ask about that day any more, so what the scenario writes stays.
    const on = dayAfter(day, -12);
    const tea = shop.bareDish({ price: '100' });
    const stranger: TradeDish = { ...tea, id: '', code: `${tea.code}-чужой` };
    const at = (time: string) => minutesTo(shop, `${on}T${time}`);
    const [shift] = await venue.sell(shop, venue.dayShift(shop, on, [shop.receipt(at('12:00:00'), shop.line(stranger, '1')), shop.receipt(at('13:00:00'), shop.line({ ...stranger, name: 'Без имени' }, '3')), shop.receipt(at('14:00:00'), shop.line(tea, '5'))]));
    const lines = `rms.sale_lines where dish_code = '${stranger.code}' and shift_version_id in (select id from rms.shift_versions where shift_id = '${shift?.id}')`;
    expect(query(trade.container, `select count(*) from ${lines}`)).toBe('2');
    query(
      trade.container,
      `update rms.sale_lines set dish_code = null, dish_name = nullif(dish_name, 'Без имени') where id in (select id from ${lines});
       update rms.costed_sales set dish_code = null where dish_code = '${stranger.code}' and shift_id = '${shift?.id}'`,
    );
    const { dishes } = await venue.api.venueDay(venue.id, on);
    expect(dishes.map(({ dishCode, dishName, quantity, problem }) => [dishCode, dishName, quantity, problem])).toEqual([[tea.code, tea.name, '5', 'no_recipe'], [null, null, '3', 'unmatched'], [null, tea.name, '1', 'unmatched']]);
    expect(await venue.api.sales(venue.id, on, { name: tea.name })).toMatchObject({ count: 1, sales: [{ quantity: '1', cost: null }] });
    expect(await venue.api.sales(venue.id, on, {})).toMatchObject({ count: 1, sales: [{ quantity: '3', cost: null }] });
    expect(await venue.api.sales(venue.id, on, tea)).toMatchObject({ count: 1, sales: [{ quantity: '5' }] });
  });
});

test('S5 is still the same after everything calculated was thrown away and made again', async ({ venue, day, trade }) => {
  await sellCaesar(venue, day, { openedAt: `${dayAfter(day, -40)}T10:00:00` });
  await venue.plan('13');
  await venue.check('before');
  const before = [await venue.shown(), await venue.api.venueDay(venue.id, day)];
  query(trade.container, 'delete from rms.costed_sales; delete from rms.shift_costs; delete from rms.stock_balances; delete from rms.stock_states; delete from rms.stock_count_differences');
  await trade.kitchen.recalculate();
  await venue.check('after');
  expect([await venue.shown(), await venue.api.venueDay(venue.id, day)]).toEqual(before);
});
