import { dayAfter, take } from '../../support/kitchen-api.js';
import { expect, inShownKopecks, minutesTo, sellCaesar, test, type Venue } from '../../support/morning-system.js';
import type { Shop, TradeDish } from '../../support/sales-system.js';
import type { Named } from '../../support/stock-api.js';

/**
 * Which items have become dearer. The price of 28 days before is the last average price in that warehouse at the end of
 * that day, by the clock of the venue. `D` is yesterday, `D-28` the last day that counts. The expected numbers come from
 * `exact-stock.ts`, the most important ones are counted by hand as well.
 */
test.describe.configure({ mode: 'default', timeout: 120_000 });

/** Contributions in kopecks by the name of the item, in the order of the answer. */
async function causesOf(venue: Venue): Promise<(readonly [string, string])[]> {
  return (await venue.shown()).causes.map(({ name, contribution }) => [name, inShownKopecks(contribution)] as const);
}

/** So many portions at noon of yesterday, at 13 %. A portion costs so little that everything is overspent. */
async function sellYesterday(venue: Venue, shop: Shop, day: string, dish: TradeDish, portions: string, sum: string): Promise<void> {
  await venue.sell(shop, ...shop.tillShifts, venue.dayShift(shop, day, [shop.receipt(minutesTo(shop, `${day}T12:00:00`), shop.line(dish, portions, sum))]));
}

test.describe('the price of 28 days before', () => {
  test('is that of the last document of the day D-28, and one of the first moment of D-27 is too late', async ({ venue, day }) => {
    const shop = venue.shop();
    const oil = await shop.goods('l');
    const dish = await shop.dish([take(oil, '1')]);
    const at = (back: number, time: string) => minutesTo(shop, `${dayAfter(day, back)}T${time}`);
    await shop.open([[oil, '10', '100']], at(-40, '10:00:00'));
    // 20 l at 110 in the last second of D-28, and 40 l at 155 in the first moment of D-27, by the clock of Moscow.
    await shop.receive([[oil, '10', '120']], at(-28, '23:59:59'));
    await shop.receive([[oil, '20', '200']], at(-27, '00:00:00'));
    await sellYesterday(venue, shop, day, dish, '10', '1000');
    await venue.plan('13');
    expect(await causesOf(venue), '10 l x (155 - 110)').toEqual([[oil.name, '450.00']]);
    const [cause] = (await venue.shown()).causes;
    expect([cause?.averagePrice, cause?.earlierAveragePrice].map((price) => inShownKopecks(price ?? ''))).toEqual(['155.00', '110.00']);
    await venue.check('two documents at midnight');

    await shop.receive([[oil, '20', '50']], at(-29, '12:00:00'));
    await venue.check('one more from the day before that');
  });

  test('is the last average and not the own price of a crumb that sales have left', async ({ venue, day }) => {
    const shop = venue.shop();
    const oil = await shop.goods('l');
    const [drop, dish] = [await shop.dish([take(oil, '0.001')], { price: '1' }), await shop.dish([take(oil, '1')])];
    const at = (back: number, time: string) => minutesTo(shop, `${dayAfter(day, back)}T${time}`);
    await shop.open([[oil, '10', '100.4']], at(-40, '10:00:00'));
    const early = dayAfter(day, -30);
    // 9.9999999999 l are sold. What stays is one ten thousand millionth, and its money is rounded to 100 of these parts.
    await venue.sell(shop, venue.dayShift(shop, early, [shop.receipt(at(-30, '12:00:00'), shop.line(drop, '9999.9999999', '1'))]));
    expect(await shop.readStock()).toEqual({ [oil.id]: { quantity: '0.0000000001', cost: '0.00000001', averagePrice: '100' } });
    await shop.receive([[oil, '100', '150.4']], at(-10, '10:00:00'));
    await sellYesterday(venue, shop, day, dish, '10', '1000');
    await venue.plan('13');
    expect(await causesOf(venue), '10 l x (150.40 - 100.40). At the price of the crumb it would be 504.00').toEqual([[oil.name, '500.00']]);
    await venue.check('after a crumb');
  });

  for (const [what, portions, left] of [['nothing was left', '10', '0'], ['more was sold than there was', '14', '-4']] as const) {
    test(`is known too if ${what} then`, async ({ venue, day }) => {
      const shop = venue.shop();
      const oil = await shop.goods('l');
      const dish = await shop.dish([take(oil, '1')]);
      const at = (back: number, time: string) => minutesTo(shop, `${dayAfter(day, back)}T${time}`);
      await shop.open([[oil, '4', '80']], at(-40, '10:00:00'));
      await shop.receive([[oil, '6', '100']], at(-39, '10:00:00'));
      await venue.sell(shop, venue.dayShift(shop, dayAfter(day, -30), [shop.receipt(at(-30, '12:00:00'), shop.line(dish, portions))]));
      expect(await shop.readStock()).toMatchObject({ [oil.id]: { quantity: left } });
      await shop.receive([[oil, '50', '122']], at(-20, '10:00:00'));
      await sellYesterday(venue, shop, day, dish, '10', '1000');
      await venue.plan('13');
      // (320 + 600) / 10 = 92
      expect(await causesOf(venue), '10 l x (122 - 92)').toEqual([[oil.name, '300.00']]);
      await venue.check(what);
    });
  }

  test('knows what had been sold between two deliveries of before', async ({ venue, day }) => {
    const shop = venue.shop();
    const oil = await shop.goods('l');
    const dish = await shop.dish([take(oil, '1')]);
    const at = (back: number, time: string) => minutesTo(shop, `${dayAfter(day, back)}T${time}`);
    await shop.open([[oil, '10', '100']], at(-40, '10:00:00'));
    await venue.sell(shop, venue.dayShift(shop, dayAfter(day, -35), [shop.receipt(at(-35, '12:00:00'), shop.line(dish, '6'))]));
    await shop.receive([[oil, '4', '200']], at(-30, '10:00:00'));
    await shop.receive([[oil, '92', '202']], at(-20, '10:00:00'));
    await sellYesterday(venue, shop, day, dish, '10', '1000');
    await venue.plan('13');
    // 4 l at 100 and 4 l at 200 are 150 a litre. Without the sale it would be 128.57. Now it is (1200 + 18584) / 100.
    expect(await causesOf(venue), '10 l x (197.84 - 150)').toEqual([[oil.name, '478.40']]);
    await venue.check('a sale between two deliveries');
  });

  test('is the one that was written down with an opening balance of nothing', async ({ venue, day }) => {
    const shop = venue.shop();
    const [oil, salt] = [await shop.goods('l'), await shop.goods()];
    const dish = await shop.dish([take(oil, '1'), take(salt, '1')]);
    const at = (back: number, time: string) => minutesTo(shop, `${dayAfter(day, back)}T${time}`);
    await shop.open([[oil, '0', '100']], at(-40, '10:00:00'));
    await shop.receive([[oil, '50', '130'], [salt, '50', '100']], at(-20, '10:00:00'));
    await sellYesterday(venue, shop, day, dish, '10', '8000');
    await venue.plan('13');
    expect(await causesOf(venue), 'nobody knew the salt then, so nobody can say that it has become dearer').toEqual([[oil.name, '300.00']]);
    await venue.check('nothing at a price');
  });

  for (const [what, quantity] of [['had come for nothing', '10'], ['was counted as nothing at a price of 0', '0']] as const) {
    test(`is none if the item ${what}: it has not become dearer`, async ({ venue, day }) => {
      const shop = venue.shop();
      const [oil, salt] = [await shop.goods('l'), await shop.goods()];
      const dish = await shop.dish([take(oil, '1'), take(salt, '1')]);
      const at = (back: number) => minutesTo(shop, `${dayAfter(day, back)}T10:00:00`);
      const first = await shop.open([[oil, quantity, '0'], [salt, '0', '10']], at(-40));
      await shop.receive([[oil, '90', '130'], [salt, '50', '60']], at(-20));
      await sellYesterday(venue, shop, day, dish, '10', '8000');
      await venue.plan('13');
      expect(await causesOf(venue), 'the salt is dearer by 50 a kilogram').toEqual([[salt.name, '500.00']]);
      await venue.check(what);

      await shop.correct('stocktake', first, { 1: '1' });
      expect((await venue.shown()).causes, 'and from the first kopeck on there is a price to compare with').toHaveLength(2);
      await venue.check('with a price');
    });
  }

  test('follows a price that is corrected today, and a delivery that is recorded today', async ({ venue, day }) => {
    const shop = venue.shop();
    const oil = await shop.goods('l');
    const dish = await shop.dish([take(oil, '1')]);
    const at = (back: number, time: string) => minutesTo(shop, `${dayAfter(day, back)}T${time}`);
    const first = await shop.open([[oil, '10', '100']], at(-40, '10:00:00'));
    await venue.sell(shop, venue.dayShift(shop, dayAfter(day, -20), [shop.receipt(at(-20, '12:00:00'), shop.line(dish, '10'))]));
    await shop.receive([[oil, '50', '150']], at(-10, '10:00:00'));
    await sellYesterday(venue, shop, day, dish, '10', '10000');
    await venue.plan('13');
    expect(await causesOf(venue)).toEqual([[oil.name, '500.00']]);

    // All of the first oil is sold since long ago: only the price of then changes, and not the cost of yesterday.
    await shop.correct('stocktake', first, { 1: '120' });
    expect(await causesOf(venue), '10 l x (150 - 120)').toEqual([[oil.name, '300.00']]);
    expect((await venue.shown()).cost).toBe('1500');
    await venue.check('a corrected price');

    await shop.receive([[oil, '10', '140']], at(-35, '10:00:00'));
    await venue.check('a late delivery');
    expect(inShownKopecks((await venue.shown()).causes[0]?.earlierAveragePrice ?? '0'), '(1200 + 1400) / 20').toBe('130.00');
  });

  test('of a preparation is its own, and it follows the ingredients that it was made of', async ({ venue, day, trade }) => {
    const shop = venue.shop();
    const [oil, garlic, sauce] = [await shop.goods('l'), await shop.goods(), await shop.preparation()];
    const recipe = await trade.kitchen.recipe(sauce, '1', [take(oil, '1'), take(garlic, '0.1')]);
    const dish = await shop.dish([take(sauce, '0.5')]);
    const at = (back: number, time: string) => minutesTo(shop, `${dayAfter(day, back)}T${time}`);
    const first = await shop.open([[oil, '10', '100'], [garlic, '10', '200']], at(-40, '10:00:00'));
    await shop.cook(recipe, '2', at(-35, '10:00:00'));
    await shop.receive([[oil, '8', '300']], at(-20, '10:00:00'));
    await shop.cook(recipe, '8', at(-15, '10:00:00'));
    await sellYesterday(venue, shop, day, dish, '10', '1000');
    await venue.plan('13');

    // 2 kg at 120 and 8 kg at 220 are 200 a kilogram. Yesterday has taken 5 kg.
    expect(await causesOf(venue), 'the sauce itself, and not the oil in it').toEqual([[sauce.name, '400.00']]);
    expect((await venue.shown()).causes).toMatchObject([{ kind: 'preparation', unit: 'kg' }]);
    await venue.check('a sauce');

    await shop.correct('stocktake', first, { 1: '150' });
    // Now 2 kg at 170 and 8 kg at 245 are 230, and 5 x (230 - 170) = 300.
    expect(await causesOf(venue)).toEqual([[sauce.name, '300.00']]);
    await venue.check('a sauce whose oil has another price now');
  });

  test('is found on a stock with a long history too, and after a change at its very beginning', async ({ venue, day, trade }) => {
    const shop = venue.shop();
    const [chicken, others] = [await shop.goods(), await trade.kitchen.manyGoods(120)];
    const dish = await shop.dish([take(chicken, '0.15')]);
    const at = (back: number, time: string) => minutesTo(shop, `${dayAfter(day, back)}T${time}`);
    const lines = (price: string): (readonly [Named, string, string])[] => [[chicken, '9.5', price], ...others.map((item) => [item, '1', '10'] as const)];
    const first = await shop.open(lines('301.13'), at(-60, '10:00:00'));
    // More than a thousand lines, so states of the stock are kept on both sides of the day that matters.
    for (const [index, back] of [-52, -45, -38, -31, -28, -27, -21, -14, -7].entries()) await shop.receive(lines(`${310 + 7 * index}.37`), at(back, '10:00:00'));
    await sellYesterday(venue, shop, day, dish, '40', '13000');
    await venue.plan('13');
    await venue.check('ten deliveries of 121 lines');
    expect(await causesOf(venue)).toHaveLength(1);
    await shop.correct('stocktake', first, { 1: '101.13' });
    await venue.check('the very first price was wrong');
  });
});

test.describe('which ones are named', () => {
  test('all from a fifth of the overspend on, the largest first, and none below', async ({ venue, day }) => {
    const shop = venue.shop();
    const [oil, flour, meat, egg, salt] = [await shop.goods('l'), await shop.goods(), await shop.goods(), await shop.goods('piece'), await shop.goods()];
    const goods = [oil, flour, meat, egg, salt];
    const dish = await shop.dish(goods.map((item) => take(item, '1')));
    const at = (back: number) => minutesTo(shop, `${dayAfter(day, back)}T10:00:00`);
    // Everything was 100 and everything was used up. Now it is 120, 119.99, 140, 90 and 100.
    await shop.open(goods.map((item) => [item, '0', '100'] as const), at(-40));
    await shop.receive([[oil, '50', '120'], [flour, '50', '119.99'], [meat, '50', '140'], [egg, '50', '90'], [salt, '50', '100']], at(-5));
    // One portion costs 569.99. With 13 % of 3615.30 the overspend is 100.001 and a fifth of it 20.0002.
    await sellYesterday(venue, shop, day, dish, '1', '3615.3');
    await venue.plan('13');
    expect((await venue.shown()).overspend).toBe('100.001');
    expect(await causesOf(venue), '20.00 looks like a fifth of 100.00 and is a little less').toEqual([[meat.name, '40.00']]);
    await venue.check('a little less than a fifth');

    const [shift] = shop.tillShifts;
    if (!shift) throw new Error('Something was sold');
    // A quarter of 1880 is 470.
    await venue.plan('25');
    await venue.sell(shop, { ...shift, receipts: [shop.receipt(minutesTo(shop, `${day}T12:00:00`), shop.line(dish, '1', '1880'))] });
    expect((await venue.shown()).overspend).toBe('99.99');
    expect(await causesOf(venue)).toEqual([[meat.name, '40.00'], [oil.name, '20.00']]);
    await venue.check('a little more than a fifth, and 19.99 of 99.99 is less');
  });

  test('nothing is named if the day was cheaper than planned, whatever has become dearer', async ({ venue, day }) => {
    await sellCaesar(venue, day, { openedAt: `${dayAfter(day, -40)}T10:00:00` });
    await venue.plan('14');
    expect(await venue.shown()).toMatchObject({ overspend: '-10.344827586', causes: [] });
    await venue.check('a saving');
    await venue.plan('13');
    expect(await causesOf(venue), 'and it is named as soon as there is something to explain').toHaveLength(1);
  });

  test('nothing is named if no item is dearer than then', async ({ venue, day }) => {
    const shop = venue.shop();
    const oil = await shop.goods('l');
    const dish = await shop.dish([take(oil, '1')]);
    await shop.open([[oil, '10', '200']], minutesTo(shop, `${dayAfter(day, -40)}T10:00:00`));
    await shop.receive([[oil, '10', '180']], minutesTo(shop, `${dayAfter(day, -2)}T10:00:00`));
    await sellYesterday(venue, shop, day, dish, '10', '4500');
    await venue.plan('13');
    expect(await venue.shown()).toMatchObject({ overspend: '1315', causes: [] });
    await venue.check('dear, but not dearer');
  });

  test('one item in two warehouses: each at its own prices, then added up', async ({ venue, day }) => {
    const [kitchen, bar] = [venue.shop(), venue.shop()];
    const oil = await kitchen.goods('l');
    const dish = await kitchen.dish([take(oil, '1')], { price: '100' });
    bar.knows([dish], [{ ...oil, kind: 'goods' }], [{ id: '', dishId: dish.id, validFrom: '2020-01-01', output: '1', ingredients: [take(oil, '1')] }]);
    for (const [shop, then, now] of [[kitchen, '100', '130'], [bar, '300', '310']] as const) {
      await shop.open([[oil, '0', then]], minutesTo(shop, `${dayAfter(day, -40)}T10:00:00`));
      await shop.receive([[oil, '50', now]], minutesTo(shop, `${dayAfter(day, -5)}T10:00:00`));
    }
    await sellYesterday(venue, kitchen, day, dish, '10', '1000');
    await sellYesterday(venue, bar, day, dish, '2', '200');
    await venue.plan('13');
    // 10 x 30 in the kitchen and 2 x 10 at the bar. The overspend is 1920 - 156 = 1764, and a fifth of it 352.80.
    expect(await causesOf(venue)).toEqual([]);
    await venue.plan('30');
    // 1920 - 360 = 1560, a fifth is 312: neither warehouse alone would do.
    expect(await causesOf(venue)).toEqual([[oil.name, '320.00']]);
    await venue.check('a kitchen and a bar');
  });
});

test('S59: counting what is left changes neither the revenue nor the food cost, the overspend and its causes', async ({ venue, day, stock }) => {
  const { shop, chicken } = await sellCaesar(venue, day, { openedAt: `${dayAfter(day, -40)}T10:00:00`, isOneReceipt: true });
  await venue.plan('13');
  const figures = async () => {
    const { revenue, cost, foodCost, overspend, deviation, causes } = await venue.shown();
    return { revenue, cost, foodCost, overspend, deviation, causes };
  };
  const before = await figures();
  expect(before).toMatchObject({ revenue: '4500', foodCost: '13.8', overspend: '34.6551724138', deviation: '0.8' });

  const [row] = await shop.count([[chicken, '12.2']], minutesTo(shop, `${day}T23:45:00`), await stock.user());

  expect(row).toMatchObject({ bookQuantity: '13', quantityDifference: '-0.8', costDifference: '-282.4827586207' });
  expect(await figures()).toEqual(before);
  await venue.check('0.8 kg are missing');
  // One of long ago, before the day that the price is compared with: the average stays what it was.
  const other = venue.shop();
  const oil = await other.goods('l');
  await other.open([[oil, '10', '100']], minutesTo(other, `${dayAfter(day, -40)}T10:00:00`));
  await other.count([[oil, '3.7']], minutesTo(other, `${dayAfter(day, -30)}T10:00:00`));
  const dish = await other.dish([take(oil, '1')], { price: '100' });
  await sellYesterday(venue, other, day, dish, '2', '200');
  await venue.check('a count of long ago');
});
