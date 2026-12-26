import { dayAfter } from '../../support/kitchen-api.js';
import { dayAddress } from '../../support/morning-api.js';
import { expect, inShownKopecks, minutesTo, sellCaesar, TEN_RECEIPTS, tenPortions, test } from '../../support/morning-system.js';
import { momentOf } from '../../support/training-shifts.js';

/**
 * S5 through the API. The numbers are written down by hand, and `check` compares every other one with fractions. After S1,
 * S2 and S3 the chicken costs 529.6551724138 and the sauce 90: 619.6551724138 of 4500. On ten receipts it is ten times
 * 52.9655172414 and ten times 9, because the money of every sale has ten decimal places.
 */
test.describe.configure({ mode: 'default', timeout: 120_000 });

const S5 = {
  state: 'calculated',
  shiftCount: 1,
  openShiftCount: 0,
  receiptCount: 10,
  revenue: '4500',
  comparedRevenue: null,
  cost: '619.655172414',
  foodCost: '13.8',
  revenueWithoutCost: '0',
  overspend: '34.655172414',
  deviation: '0.8',
} as const;

test('S5: at a target of 13 % the day has cost 34.66 more, and that opens to ten sales and to the receipt of S1', async ({ venue, morning, day }) => {
  const { shop, chicken, sauce, dish, opening, delivery } = await sellCaesar(venue, day, { openedAt: `${dayAfter(day, -40)}T10:00:00` });
  await venue.plan('13');

  await test.step('the morning', async () => {
    const shown = await venue.shown();
    expect(shown).toMatchObject({ id: venue.id, name: venue.name, city: 'Приозёрск', brandNames: ['Лукошко Пицца'], hasTill: true, target: '13', ...S5, unknownCosts: [] });
    expect(shown.causes).toMatchObject([{ stockItemId: chicken.id, name: chicken.name, unit: 'kg', kind: 'goods' }]);
    const [cause] = shown.causes;
    expect([cause?.contribution, cause?.averagePrice, cause?.earlierAveragePrice].map((one) => inShownKopecks(one ?? '')), '1.5 kg x (353.10… - 340)').toEqual(['19.66', '353.10', '340.00']);
    expect(shown.days.at(-1)).toEqual({ day, state: 'calculated', revenue: '4500', foodCost: '13.8', revenueWithoutCost: '0', overspend: '34.655172414', target: '13' });
  });

  await test.step('the day of the venue', async () => {
    const shown = await morning.venueDay(venue.id, day);
    expect(shown).toMatchObject({ venue: { id: venue.id, name: venue.name }, day, target: '13', ...S5 });
    expect(shown.shifts).toMatchObject([{ accountingDay: day, receiptCount: 10, total: '4500' }]);
    expect(shown.dishes).toEqual([
      { dishCode: dish.code, dishName: dish.name, dish: { id: dish.id, name: dish.name }, quantity: '10', sum: '4500', cost: '619.655172414', foodCost: '13.8', problem: null, overspend: '34.655172414' },
    ]);
    expect(shown.items.map(({ stockItemId, quantity, cost, averagePrice }) => [stockItemId, quantity, cost, inShownKopecks(averagePrice)]), 'the largest cost first').toEqual([
      [chicken.id, '1.5', '529.655172414', '353.10'],
      [sauce.id, '0.3', '90', '300.00'],
    ]);
    const [ofChicken] = shown.items;
    expect(ofChicken, 'the receipt of S1: 9.5 kg at 360').toMatchObject({ name: chicken.name, unit: 'kg', kind: 'goods', hasEarlierDocuments: false });
    expect(ofChicken?.documents.map(({ id, kind, quantity, price, userName, ingredients }) => [id, kind, quantity, price, userName, ingredients])).toEqual([
      [delivery, 'goods_receipt', '9.5', '360', 'Анна Волкова', []],
      [opening, 'stocktake', '5', '340', 'Анна Волкова', []],
    ]);
    expect(ofChicken?.documents[0]?.happenedAt).toBe(new Date(momentOf(`${dayAfter(day, -1)}T14:05:00`)).toISOString());
  });

  await test.step('the ten sales', async () => {
    const { count, sales } = await morning.sales(venue.id, day, dish);
    expect(count).toBe(10);
    expect(sales.map(({ soldAt, quantity, sum }) => [soldAt, quantity, sum]), 'the newest first').toEqual(
      TEN_RECEIPTS.toReversed().map((time) => [new Date(momentOf(`${day}T${time}`)).toISOString(), '1', '450']),
    );
    const [shift] = (await morning.venueDay(venue.id, day)).shifts;
    for (const sale of sales) expect(sale).toMatchObject({ shiftId: shift?.id, shiftNumber: shift?.number });
    expect(new Set(sales.flatMap(({ receiptNumbers }) => receiptNumbers)).size, 'every receipt once').toBe(10);
    expect(sales.map(({ shiftId: _shiftId, ...sale }) => sale), 'with the cost of each').toEqual(venue.expectedSales(day, dish));
  });
  await venue.check('S5 in fractions');
  await shop.check('and the stock of S3');
});

test.describe('whether the chicken has become dearer depends on the day when it was counted first', () => {
  for (const [days, isNamed] of [[-28, true], [-27, false]] as const) {
    test(`an opening balance on the day D${days}: the chicken is ${isNamed ? '' : 'not '}named`, async ({ venue, day }) => {
      const { chicken } = await sellCaesar(venue, day, { openedAt: `${dayAfter(day, days)}T12:00:00`, isOneReceipt: true });
      await venue.plan('13');
      const { cost, overspend, causes } = await venue.shown();
      expect([cost, overspend]).toEqual(['619.6551724138', '34.6551724138']);
      expect(causes.map(({ stockItemId, contribution }) => [stockItemId, inShownKopecks(contribution)])).toEqual(isNamed ? [[chicken.id, '19.66']] : []);
      await venue.check(`counted on D${days}`);
    });
  }
});

test('S22: a corrected price of the delivery changes the morning at once', async ({ venue, day }) => {
  const { shop, delivery } = await sellCaesar(venue, day, { openedAt: `${dayAfter(day, -40)}T10:00:00` });
  await venue.plan('13');
  await shop.correct('goods_receipt', delivery, { 1: '370' });

  // (1700 + 9.5 x 370) / 14.5 x 0.15 = 53.9482758621, ten times, + 90
  expect(await venue.shown()).toMatchObject({ cost: '629.482758621', foodCost: '14', deviation: '1', overspend: '44.482758621' });
  await venue.check('S22');
  await shop.correct('goods_receipt', delivery, { 1: '300' });
  // (1700 + 2850) / 14.5 x 0.15 = 47.0689655172, ten times, + 90
  const cheaper = await venue.shown();
  expect(cheaper).toMatchObject({ cost: '560.689655172', foodCost: '12.5', deviation: '-0.5', overspend: '-24.310344828', causes: [] });
  await venue.check('cheaper than planned');
});

test('a receipt that is recorded late changes the morning too, and so does a sale that the till has corrected', async ({ venue, day, trade }) => {
  const { shop, chicken, dish } = await sellCaesar(venue, day, { openedAt: `${dayAfter(day, -40)}T10:00:00` });
  await venue.plan('13');
  const before = await venue.shown();
  await shop.receive([[chicken, '14.5', '400']], minutesTo(shop, `${day}T12:00:00`));
  const after = await venue.shown();
  expect(Number(after.cost)).toBeGreaterThan(Number(before.cost));
  await venue.check('a late receipt in the middle of the day');

  const [shift] = shop.tillShifts;
  if (!shift) throw new Error('S3 is in the till');
  const grown = { ...shift, receipts: [...shift.receipts, shop.receipt(minutesTo(shop, `${day}T22:00:00`), shop.line(dish, '3', '900'))] };
  await venue.sell(shop, grown);
  expect(await venue.shown()).toMatchObject({ receiptCount: 11, revenue: '5400' });
  await venue.check('a receipt more');
  expect(await trade.api.correctionsOf((await venue.settle(shop))[0]?.id ?? '')).toHaveLength(1);

  const { sales } = await venue.api.sales(venue.id, day, dish);
  expect(sales.map(({ shiftId: _shiftId, ...sale }) => sale)).toEqual(venue.expectedSales(day, dish));
});

test('numbers are written like everywhere: percentages without zeros at the end, no deviation is 0 and never −0', async ({ venue, day, trade }) => {
  const shop = venue.shop();
  const oil = await shop.goods('l');
  const dish = await shop.dish([{ stockItemId: oil.id, quantity: '1' }], { price: '1000' });
  await shop.open([[oil, '100', '139.96']], minutesTo(shop, `${dayAfter(day, -40)}T10:00:00`));
  await venue.sell(shop, venue.dayShift(shop, day, tenPortions(shop, day, dish)));
  await venue.plan('14.0');

  const raw = (await trade.stock.api.ask(dayAddress(venue.id, day))).body;
  // 1399.6 of 10000 is 13.996 %, shown as 14, and that is exactly the target. The money says a little less.
  expect(raw).toMatchObject({ target: '14', foodCost: '14', deviation: '0', overspend: '-0.4', revenue: '10000', cost: '1399.6' });
  await venue.plan('14.5');
  expect((await trade.stock.api.ask(dayAddress(venue.id, day))).body).toMatchObject({ target: '14.5', foodCost: '14', deviation: '-0.5', overspend: '-50.4' });
  await venue.check('almost as planned');
});
