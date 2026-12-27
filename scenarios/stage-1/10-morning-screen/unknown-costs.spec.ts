import { query } from '../../support/database.js';
import { dayAfter, take } from '../../support/kitchen-api.js';
import { expect, figuresIn, minutesTo, sellCaesar, simpleShop, tenPortions, test, venueOf } from '../../support/morning-system.js';
import type { TradeDish } from '../../support/sales-system.js';
import { waitFor } from '../../support/waiting.js';

/** What is not known is said, with the reason and the revenue it is about, and it is never a 0 and never a saving. */
test.describe.configure({ mode: 'default', timeout: 120_000 });

const REFUSAL = 'scenario_morning_refusal';

test('a dish without a recipe: the food cost cannot be compared, and the overspend counts only what is known', async ({ venue, day }) => {
  const { shop, dish } = await sellCaesar(venue, day, { openedAt: `${dayAfter(day, -40)}T10:00:00`, isOneReceipt: true });
  await venue.plan('13');
  const pasta = shop.bareDish({ price: '520' });
  const [shift] = shop.tillShifts;
  if (!shift) throw new Error('S3 is in the till');
  await venue.sell(shop, { ...shift, receipts: [...shift.receipts, shop.receipt(minutesTo(shop, `${day}T15:00:00`), shop.line(pasta, '10'))] });

  const shown = await venue.shown();
  // 619.655… of 9700 are 6.4 %: far below 13, and still 34.66 too much.
  expect(shown).toMatchObject({ revenue: '9700', cost: '619.6551724138', revenueWithoutCost: '5200', foodCost: '6.4', deviation: null, overspend: '34.6551724138' });
  expect(shown.unknownCosts).toEqual([{ problem: 'no_recipe', revenue: '5200', dishNames: [pasta.name], missing: [] }]);
  expect(shown.causes, 'the reason stays').toHaveLength(1);
  expect(shown.days.at(-1)).toMatchObject({ foodCost: '6.4', revenueWithoutCost: '5200', overspend: '34.6551724138' });
  await venue.check('incomplete');

  const { dishes } = await venue.api.venueDay(venue.id, day);
  expect(dishes.map(({ dishCode, cost, overspend, problem }) => [dishCode, cost, overspend, problem]), 'the largest sum first').toEqual([
    [pasta.code, null, null, 'no_recipe'],
    [dish.code, '619.6551724138', '34.6551724138', null],
  ]);

  // Somebody writes the recipe, and the day is complete.
  await shop.recipe(pasta, [{ stockItemId: (await venue.api.venueDay(venue.id, day)).items[0]?.stockItemId ?? '', quantity: '0.1' }]);
  await venue.check('with a recipe');
  expect(await venue.shown()).toMatchObject({ revenueWithoutCost: '0', unknownCosts: [] });
});

test('every reason is named with its own revenue and its own dishes', async ({ venue, day, trade }) => {
  const { shop, item, dish } = await simpleShop(venue, day);
  await venue.plan('20');
  const fresh = await shop.goods();
  const [soup, stew] = [await shop.dish([take(fresh, '1')], { price: '300' }), await shop.dish([take(fresh, '1'), take(item, '1')], { price: '250' })];
  const pasta = shop.bareDish({ price: '520' });
  const stranger: TradeDish = { id: '', code: `чужое-${dish.code}`, name: 'Борщ из кассы', price: '380' };
  const other: TradeDish = { ...stranger, code: `ещё-${dish.code}`, name: 'Компот из кассы', price: '90' };
  const at = (time: string) => minutesTo(shop, `${day}T${time}`);
  // Counted in the middle of the day: the first soup has no cost, the second one has.
  await shop.open([[fresh, '10', '50']], at('14:00:00'));
  await venue.sell(
    shop,
    venue.dayShift(shop, day, [
      shop.receipt(at('12:00:00'), shop.line(dish, '2'), shop.line(soup, '1'), shop.line(stew, '1'), shop.line(stranger, '1')),
      shop.receipt(at('16:00:00'), shop.line(soup, '1'), shop.line(pasta, '1'), shop.line(other, '2'), shop.line(stranger, '1')),
    ]),
  );
  const shown = await venue.shown();
  expect(shown).toMatchObject({ revenue: '3210', cost: '250', revenueWithoutCost: '2010', deviation: null, overspend: '10' });
  const byProblem = new Map(shown.unknownCosts.map(({ problem, revenue, dishNames }) => [problem, [revenue, dishNames.toSorted()]]));
  expect(Object.fromEntries(byProblem)).toEqual({
    no_price_yet: ['550', [soup.name, stew.name].toSorted()],
    no_recipe: ['520', [pasta.name]],
    unmatched: ['940', ['Борщ из кассы', 'Компот из кассы']],
  });
  expect(shown.unknownCosts, 'each once').toHaveLength(3);
  await venue.check('three reasons');
  expect((await venue.api.venueDay(venue.id, day)).dishes.find(({ dishCode }) => dishCode === soup.code), 'one of two portions has no cost').toMatchObject({ quantity: '2', cost: null, overspend: null, problem: 'no_price_yet' });
  await expect(trade.kitchen.recalculate()).resolves.toBeDefined();
  await venue.check('calculated anew');
});

test('what was not on the stock is named with its warehouse, each once, and for no other reason', async ({ venue, day }) => {
  const [kitchen, bar] = [venue.shop(), venue.shop()];
  const [oil, flour, salt, ice] = [await kitchen.goods('l'), await kitchen.goods(), await kitchen.goods(), await kitchen.goods()];
  const [bread, cake] = [await kitchen.dish([take(oil, '1'), take(flour, '1'), take(salt, '1')]), await kitchen.dish([take(flour, '1'), take(salt, '1')])];
  const [cocktail, pasta] = [await bar.dish([take(ice, '1'), take(oil, '1')]), kitchen.bareDish()];
  bar.knows([], [oil, ice].map((item) => ({ ...item, kind: 'goods' })));
  // The salt was there all the time, and the oil of the kitchen since three o'clock.
  await kitchen.open([[salt, '10', '20']], minutesTo(kitchen, `${dayAfter(day, -5)}T10:00:00`));
  await kitchen.open([[oil, '10', '100']], minutesTo(kitchen, `${day}T15:00:00`));
  const [noon, evening] = [`${day}T12:00:00`, `${day}T18:00:00`];
  await venue.sell(kitchen, venue.dayShift(kitchen, day, [kitchen.receipt(minutesTo(kitchen, noon), kitchen.line(bread, '1'), kitchen.line(cake, '1')), kitchen.receipt(minutesTo(kitchen, evening), kitchen.line(bread, '1'), kitchen.line(pasta, '1'))]));
  await venue.sell(bar, venue.dayShift(bar, day, [bar.receipt(minutesTo(bar, noon), bar.line(cocktail, '2'))]));

  const { unknownCosts } = await venue.shown();
  const missingOf = (problem: string) => unknownCosts.find((one) => one.problem === problem)?.missing ?? [];
  const inWarehouse = (item: { readonly id: string; readonly name: string }, { warehouse }: typeof bar) => ({ stockItemId: item.id, name: item.name, warehouseName: warehouse.name });
  const expected = [inWarehouse(oil, kitchen), inWarehouse(flour, kitchen), inWarehouse(ice, bar), inWarehouse(oil, bar)];
  expect(missingOf('no_price_yet')).toHaveLength(expected.length);
  expect(missingOf('no_price_yet')).toEqual(expect.arrayContaining(expected));
  for (const { warehouse } of [kitchen, bar]) {
    const names = missingOf('no_price_yet').flatMap(({ name, warehouseName }) => (warehouseName === warehouse.name ? name : []));
    expect(names, 'in the order of the names').toEqual(names.toSorted());
  }
  expect(unknownCosts.find(({ problem }) => problem === 'no_recipe'), 'a dish without a recipe lacks no item').toMatchObject({ missing: [] });
  await venue.check('two warehouses');

  await bar.open([[ice, '5', '1'], [oil, '5', '90']], minutesTo(bar, `${day}T19:00:00`));
  await venue.check('counted after the sale: that helps only the next ones');
  expect((await venue.shown()).unknownCosts.find(({ problem }) => problem === 'no_price_yet')?.missing).toHaveLength(expected.length);
});

test('without any cost there is no food cost, no overspend and no zero, only the revenue', async ({ venue, day }) => {
  const shop = venue.shop();
  await venue.plan('13');
  const pasta = shop.bareDish({ price: '520' });
  await venue.sell(shop, venue.dayShift(shop, day, tenPortions(shop, day, pasta)));
  expect(await venue.shown()).toMatchObject({ state: 'calculated', revenue: '5200', cost: null, foodCost: null, revenueWithoutCost: '5200', overspend: null, deviation: null, causes: [], unknownCosts: [{ problem: 'no_recipe', revenue: '5200' }] });
  await venue.check('nothing is known');
});

test('what a dish without a cost has taken makes nothing dearer', async ({ venue, day }) => {
  const shop = venue.shop();
  const [oil, never] = [await shop.goods('l'), await shop.goods()];
  const [plain, partly] = [await shop.dish([take(oil, '1')], { price: '1000' }), await shop.dish([take(oil, '100'), take(never, '1')], { price: '1000' })];
  await shop.open([[oil, '1000', '100']], minutesTo(shop, `${dayAfter(day, -40)}T10:00:00`));
  await shop.receive([[oil, '1000', '120']], minutesTo(shop, `${dayAfter(day, -2)}T10:00:00`));
  await venue.sell(shop, venue.dayShift(shop, day, [shop.receipt(minutesTo(shop, `${day}T12:00:00`), shop.line(plain, '1'), shop.line(partly, '1'))]));
  // One litre is 10 dearer. The other 100 litres are 1000 dearer, but nobody knows what that dish has cost.
  await venue.plan('5');
  expect((await venue.shown()).causes, 'a fifth of 60 is more than 10').toEqual([]);
  await venue.check('at 5 %');
  const { cost, items } = await venue.api.venueDay(venue.id, day);
  expect(cost).toBe(items[0]?.cost);
  expect(items, 'the 100 litres stand on the page of the shift, where nothing has to add up to a cost').toMatchObject([{ stockItemId: oil.id, quantity: '1' }]);
  await venue.plan('6');
  expect((await venue.shown()).causes.map(({ stockItemId, contribution }) => [stockItemId, Number(contribution)]), 'and exactly a fifth of 50').toEqual([[oil.id, 10]]);
  await venue.check('at 6 %');
});

test.describe('while a shift is being calculated', () => {
  function refuseCostsOf(container: string, warehouseId: string): void {
    query(
      container,
      `create schema ${REFUSAL}; create function ${REFUSAL}.refuse() returns trigger language plpgsql as
       $$ begin if coalesce(new.warehouse_id, old.warehouse_id) = '${warehouseId}' then raise exception 'the stock of the scenario is closed'; end if; return coalesce(new, old); end $$;
       create trigger scenario_morning_refusal before insert or update or delete on rms.stock_balances for each row execute function ${REFUSAL}.refuse()`,
    );
  }
  const release = (container: string) => query(container, `drop schema if exists ${REFUSAL} cascade`);
  const NOTHING_ABOUT_COSTS = { cost: null, foodCost: null, revenueWithoutCost: null, overspend: null, deviation: null };

  test('the revenue is there at once, everything about costs waits, and nobody is shown the costs of before', async ({ venue, day, trade, morning }) => {
    const { shop, dish } = await simpleShop(venue, day);
    await venue.plan('20');
    const at = (time: string) => minutesTo(shop, `${day}T${time}`);
    const first = venue.dayShift(shop, day, [shop.receipt(at('10:00:00'), shop.line(dish, '1'))], { closedAt: `${day}T11:00:00` });
    const second = venue.dayShift(shop, day, [shop.receipt(at('13:00:00'), shop.line(dish, '2'))], { openedAt: `${day}T12:00:00` });
    await venue.sell(shop, first, second);
    const before = await venue.shown();
    expect(before).toMatchObject({ state: 'calculated', cost: '300', overspend: '30' });
    const { container } = trade;
    try {
      refuseCostsOf(container, shop.warehouse.id);
      // The till corrects the second shift. The first one stays calculated.
      await shop.put({ ...second, receipts: [...second.receipts, shop.receipt(at('14:00:00'), shop.line(dish, '1'))] });
      const shown = await waitFor('the new revenue is there', 30_000, async () => {
        const now = await venue.shown();
        return now.revenue === '1800' ? now : undefined;
      });
      expect(figuresIn(shown)).toEqual({ state: 'calculating', shiftCount: 2, openShiftCount: 0, receiptCount: 3, revenue: '1800', comparedRevenue: null, ...NOTHING_ABOUT_COSTS });
      expect([shown.causes, shown.unknownCosts], 'nobody knows yet whether a cost is missing').toEqual([[], []]);
      expect(shown.days.at(-1)).toEqual({ day, state: 'calculating', revenue: '1800', foodCost: null, revenueWithoutCost: null, overspend: null, target: '20' });

      const opened = await morning.venueDay(venue.id, day);
      expect(figuresIn(opened)).toEqual(figuresIn(shown));
      expect(opened.causes).toEqual([]);
      const all = await morning.morning();
      expect(all.group.state, 'the whole group waits for it').toBe('calculating');
      expect(all.group, 'a part of the costs is no cost of the group').toMatchObject(NOTHING_ABOUT_COSTS);
      expect(all.group.revenue).not.toBeNull();
      expect(all.days.at(-1)).toMatchObject({ state: 'calculating', foodCost: null, overspend: null });
      expect(venueOf(all, venue).revenue).toBe('1800');
    } finally {
      release(container);
    }
    await venue.check('calculated');
    expect(await venue.shown()).toMatchObject({ state: 'calculated', cost: '400', overspend: '40' });
  });
});
