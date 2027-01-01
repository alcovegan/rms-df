import { dayAfter } from '../../support/kitchen-api.js';
import { mappingOf, parseObjects } from '../../support/json.js';
import { MorningApi } from '../../support/morning-api.js';
import { minutesTo, sellCaesar } from '../../support/morning-system.js';
import { expect, Shelf, test } from '../../support/shortages-system.js';
import { SHORTAGE_REVIEWED } from '../../support/stock-api.js';
import { ANNA, OLGA, PETR } from '../../support/stock-system.js';
import { momentOf } from '../../support/training-shifts.js';

/**
 * S59 through the API. The numbers are written down by hand: after S5 there are 14.5 - 1.5 = 13 kg of chicken in the books
 * for 5120 - 529.655172414 = 4590.344827586, 12.2 are counted, and 0.8 of 13 are 282.4827586207.
 */
test.describe.configure({ mode: 'default', timeout: 120_000 });

const COUNTED_MINUTES_AGO = 2;

/** The fields of ticket 10. S59 says that these answers do not change, so nothing new about counts may be in them either. */
const FIGURES = ['comparedRevenue', 'cost', 'deviation', 'foodCost', 'openShiftCount', 'overspend', 'receiptCount', 'revenue', 'revenueWithoutCost', 'shiftCount', 'state'];
const OF_MORNING = ['comparedDay', 'day', 'days', 'exchange', 'group', 'unassigned', 'venues'];
const OF_VENUE = [...FIGURES, 'brandNames', 'causes', 'city', 'days', 'hasEarlierTarget', 'hasTill', 'id', 'name', 'target', 'unknownCosts'].toSorted();
/** Ticket 17 adds the cities and the brands beside these, and the city of a venue. They may be there or not. */
const keysWithout = (source: object, ...mayBeThere: readonly string[]) => Object.keys(source).filter((key) => !mayBeThere.includes(key)).toSorted();
const OF_DAY = [...FIGURES, 'causes', 'day', 'dishes', 'items', 'shifts', 'target', 'venue'].toSorted();

test('S59: 0.8 kg are missing for 282.48 beside an overspend of 34.66, and neither figure of the morning changes', async ({ venue, day, trade, stock }) => {
  const { shop, chicken, opening } = await sellCaesar(venue, day, { openedAt: `${dayAfter(day, -40)}T10:00:00` });
  await venue.plan('13');
  const [api, shelf] = [new MorningApi(trade.stock.api), new Shelf(shop)];
  /** Exactly as the server writes them, only without what the exchange with the till says. */
  const morning = async () => {
    const { venues, day: shownDay } = mappingOf((await api.ask()).body);
    const own = parseObjects(JSON.stringify(venues)).find(({ id }) => id === venue.id);
    return { shownDay, own, ofDay: (await api.askDay(venue.id, day)).body };
  };
  const before = await morning();
  expect(before.own).toMatchObject({ revenue: '4500', foodCost: '13.8', overspend: '34.655172414', deviation: '0.8' });
  await shelf.expectNothing('nobody has counted yet');

  const count = await shelf.count([[chicken, '12.2']], COUNTED_MINUTES_AGO, await stock.user(PETR));

  await test.step('both losses, each in its own place', async () => {
    expect(await morning(), 'figure by figure as before').toEqual(before);
    expect(await shelf.api.of(shop.warehouse)).toEqual({
      warehouseId: shop.warehouse.id,
      warehouseName: shop.warehouse.name,
      venueName: venue.name,
      cost: '282.4827586207',
      items: [
        {
          countId: count,
          stockItemId: chicken.id,
          name: chicken.name,
          unit: 'kg',
          kind: 'goods',
          quantity: '0.8',
          cost: '282.4827586207',
          countedAt: shop.iso(COUNTED_MINUTES_AGO),
          userName: PETR,
          since: { at: new Date(momentOf(`${dayAfter(day, -40)}T10:00:00`)).toISOString(), isFirst: true },
          previousSurplus: null,
          nextSurplus: null,
          countsTogether: 1,
          reviewedBefore: null,
        },
      ],
    });
    expect(shop.broughtBy(chicken.id)[0]?.id, 'since the opening balance').toBe(opening);
    await shelf.check('S59 in fractions');
    await venue.check('S5 in fractions');
  });

  await test.step('somebody has looked at it', async () => {
    const stockBefore = await shop.readStock();
    await shelf.review([chicken], await stock.user(OLGA));
    await shelf.expectNothing('it is off the list');
    expect(await morning(), 'and the morning is still the same').toEqual(before);
    expect(await shop.readStock(), 'neither the stock nor its money').toEqual(stockBefore);
    const entries = await shelf.api.entriesAbout(chicken);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ action: SHORTAGE_REVIEWED, userName: OLGA, lines: [{ name: chicken.name, quantity: '0.8', cost: '282.4827586207' }] });
    await shop.check('the stock and the count in fractions');
  });
});

test('no field of the morning speaks about a count', async ({ venue, day, trade, morning }) => {
  const { shop, chicken } = await sellCaesar(venue, day, { openedAt: `${dayAfter(day, -40)}T10:00:00`, isOneReceipt: true });
  await new Shelf(shop).count([[chicken, '12.2']], COUNTED_MINUTES_AGO);
  const whole = mappingOf((await morning.ask()).body);
  expect(keysWithout(whole, 'brands', 'cities')).toEqual(OF_MORNING);
  const own = parseObjects(JSON.stringify(whole['venues'])).find(({ id }) => id === venue.id);
  expect(keysWithout(own ?? {}, 'cityId')).toEqual(OF_VENUE);
  expect(Object.keys(mappingOf(whole['group'])).toSorted()).toEqual([...FIGURES, 'target'].toSorted());
  expect(Object.keys(mappingOf((await new MorningApi(trade.stock.api).askDay(venue.id, day)).body)).toSorted()).toEqual(OF_DAY);
});

test('a second count two weeks later: missing since the first one, and what was missing then stays beside it', async ({ shelf, stock }) => {
  const { shop } = shelf;
  const oil = await shop.goods('l');
  await shop.open([[oil, '20', '100']], 30 * 24 * 60);
  const first = await shelf.count([[oil, '18']], 14 * 24 * 60, await stock.user(ANNA));
  expect(await shelf.shown(oil)).toMatchObject({ quantity: '2', cost: '200', since: { at: shop.iso(30 * 24 * 60), isFirst: true } });
  await shop.receive([[oil, '5', '130']], 10 * 24 * 60);
  const second = await shelf.count([[oil, '20']], 60, await stock.user(PETR));

  // 18 at 100 and 5 at 130 are 2450 for 23 litres: three of them are 319.5652173913.
  const items = (await shelf.api.of(shop.warehouse))?.items ?? [];
  expect(items.map(({ countId, quantity, cost, userName, countedAt, since }) => ({ countId, quantity, cost, userName, countedAt, since }))).toEqual([
    { countId: second, quantity: '3', cost: '319.5652173913', userName: PETR, countedAt: shop.iso(60), since: { at: shop.iso(14 * 24 * 60), isFirst: false } },
    { countId: first, quantity: '2', cost: '200', userName: ANNA, countedAt: shop.iso(14 * 24 * 60), since: { at: shop.iso(30 * 24 * 60), isFirst: true } },
  ]);
  await shelf.check('two shortages of one item');

  await shelf.review([oil]);
  await shelf.expectNothing('both were looked at');
});

test('what nobody has reviewed stays, however old it is', async ({ shelf }) => {
  const { shop } = shelf;
  const oil = await shop.goods('l');
  await shop.open([[oil, '10', '100']], 401 * 24 * 60);
  await shelf.count([[oil, '9']], 400 * 24 * 60);
  await shelf.count([[oil, '9']], 200 * 24 * 60);
  expect(await shelf.shown(oil), 'the later count agrees with the books and takes nothing back').toMatchObject({ quantity: '1', cost: '100', countedAt: shop.iso(400 * 24 * 60) });
  await shelf.check('more than a year old');
});

test('the period of a preparation begins when it was cooked first, and a delivery recorded late moves the first day', async ({ shelf, trade }) => {
  const { shop } = shelf;
  const [oil, sauce] = [await shop.goods('l'), await shop.preparation()];
  const recipe = await trade.kitchen.recipe(sauce, '1', [{ stockItemId: oil.id, quantity: '2' }]);
  await shop.receive([[oil, '10', '100']], 500);
  await shop.cook(recipe, '3', 400);
  await shelf.count([[sauce, '2.5'], [oil, '3.9']], 300);
  expect(await shelf.shown(sauce)).toMatchObject({ kind: 'preparation', quantity: '0.5', cost: '100', since: { at: shop.iso(400), isFirst: true } });
  expect(await shelf.shown(oil)).toMatchObject({ quantity: '0.1', cost: '10', since: { at: shop.iso(500), isFirst: true } });
  await shelf.check('a sauce and its oil');

  await shop.receive([[oil, '1', '100']], 700);
  expect(await shelf.shown(oil)).toMatchObject({ quantity: '1.1', cost: '110', since: { at: shop.iso(700), isFirst: true } });
  await shelf.check('an earlier delivery');
});

test('a day of the calendar decides nothing: a count of today and one of yesterday both show at once', async ({ shelf, day }) => {
  const { shop } = shelf;
  const [oil, salt] = [await shop.goods('l'), await shop.goods()];
  await shop.open([[oil, '10', '100'], [salt, '10', '10']], minutesTo(shop, `${dayAfter(day, -5)}T10:00:00`));
  await shelf.count([[salt, '8']], minutesTo(shop, `${day}T01:00:00`));
  await shelf.count([[oil, '8']], 0);
  expect((await shelf.api.of(shop.warehouse))?.items.map(({ name }) => name), 'the largest money first').toEqual([oil.name, salt.name]);
  await shelf.check('yesterday and right now');
});
