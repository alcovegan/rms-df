import type { Page } from '@playwright/test';

import { DATABASE_DOWN, LOADING, SERVER_SILENT } from '../../support/app-page.js';
import { NO_SHIFTS } from '../../support/morning-pages.js';
import { openPage } from '../../support/open-page.js';
import type { PageLine } from '../../support/page-line.js';
import { ALL_GROUP, BY_BRAND, NEVER_COUNTED_HERE, NO_BRAND, NO_CITY, NO_TILL_AT_ALL, PART_OF_SALES, PartsPages, SALES_UNSEEN, shownRoubles, shownSaved, shownVenueCount, WITHOUT_BRAND_NAME } from '../../support/parts-pages.js';
import { CHICKEN, DAY, morningOf } from '../../support/prepared-morning.js';
import * as parts from '../../support/prepared-parts.js';
import { shownSum } from '../../support/sales-pages.js';
import { expect, test } from '../../support/sales-system.js';
import { NOW } from '../../support/prepared-shortages.js';
import { PAGE_UPDATE_TIMEOUT_MS } from '../../support/status-page.js';
import type { StockSystem } from '../../support/stock-system.js';

/** When grouping helps, what a row and the morning of a part say, and what happens to addresses of nothing. The answers are put together here. */
test.describe.configure({ mode: 'default', timeout: 90_000 });
test.use({ timezoneId: 'Europe/Moscow' });

const { BRANDS, CANTEEN, CITIES, COFFEE, FOREST, GROUP, LAKE, NETWORK, PIES, RIVER, VENUES } = parts;
const pagesOf = (stock: StockSystem, page: Page) => new PartsPages(page, stock.system.webUrl);

async function open(page: Page, pageLine: PageLine, stock: StockSystem, morning: object, more: Readonly<Record<string, unknown>> = {}): Promise<PartsPages> {
  pageLine.answerWith({ ...parts.FULL, '/api/morning': morning, ...more });
  const pages = pagesOf(stock, page);
  await pages.liveAt(NOW);
  await pages.openMorning();
  return pages;
}

const [first, second, third] = VENUES;
const three = [first, second, third].filter((venue) => venue !== undefined);
/** One city; two sets of brands, one of them with two venues: only brands help. */
const oneCity = three.map((venue, index) => (index === 2 ? { ...venue, brandIds: first?.brandIds ?? [], brandNames: first?.brandNames ?? [] } : venue));
/** One city each and one brand each. */
const apart = [VENUES[0], VENUES[4] && { ...VENUES[4], brandIds: [PIES.id], brandNames: [PIES.name] }, VENUES[5]].filter((venue) => venue !== undefined);

test('only the grouping that has two parts, one of them with two venues, is offered, and then there is no switch', async ({ page, pageLine, stock }) => {
  const figures = parts.figures('5000', '100');
  // Every set of brands has one venue.
  const byCity = [VENUES[0], VENUES[1], VENUES[5]].filter((venue) => venue !== undefined);
  const citiesOnly = parts.groupedMorning(byCity, GROUP, [parts.cityPart(FOREST, byCity, figures), parts.cityPart(LAKE, byCity, figures)], [[CANTEEN], [PIES, CANTEEN], [COFFEE]].map((brands) => parts.brandPart(brands, byCity, figures)));
  const pages = await open(page, pageLine, stock, citiesOnly);
  await expect.poll(() => pages.partIds('cities')).toEqual([FOREST.id, LAKE.id]);
  await pages.expectNoSwitch();
  expect(await pages.partIds('brands')).toEqual([]);

  const brandsOnly = parts.groupedMorning(oneCity, GROUP, [parts.cityPart(FOREST, oneCity, figures)], [parts.brandPart([CANTEEN], oneCity, figures), parts.brandPart([PIES, CANTEEN], oneCity, figures)]);
  pageLine.answerWith({ '/api/morning': brandsOnly });
  await expect.poll(() => pages.partIds('brands'), { timeout: PAGE_UPDATE_TIMEOUT_MS }).toEqual(brandsOnly.brands.map(({ id }) => id));
  await pages.expectNoSwitch();
  expect(await pages.partIds('cities')).toEqual([]);
});

const plain = {
  'one city, and every brand has one venue': parts.groupedMorning(three, GROUP, [parts.cityPart(FOREST, three, GROUP)], [parts.brandPart([CANTEEN], three, GROUP), parts.brandPart([PIES, CANTEEN], three, GROUP), parts.brandPart([COFFEE], three, GROUP)]),
  'every city and every brand has one venue': parts.groupedMorning(apart, GROUP, [FOREST, RIVER, LAKE].map((city) => parts.cityPart(city, apart, GROUP)), [[CANTEEN], [PIES], [COFFEE]].map((brands) => parts.brandPart(brands, apart, GROUP))),
  'a server that is older than the page': morningOf(VENUES, GROUP),
};

for (const [what, morning] of Object.entries(plain)) {
  test(`${what}: the list of the venues as before, without a part and without a switch`, async ({ page, pageLine, stock }) => {
    const pages = await open(page, pageLine, stock, morning);
    for (const venue of morning.venues) await pages.expectText(new RegExp(venue.name));
    await pages.expectNoSwitch();
    expect(await pages.partIds('cities')).toEqual([]);
    expect(await pages.partIds('brands')).toEqual([]);
    expect(await pages.venuesText()).not.toMatch(/\d заведени[еяй]/i);
  });
}

test('a part says in its row what is missing, in the words of the row of a venue, and saved money has its minus', async ({ page, pageLine, stock }) => {
  const calculating = parts.figures('4100', '0', { state: 'calculating', cost: null, foodCost: null, revenueWithoutCost: null, overspend: null, deviation: null });
  const noTarget = parts.figures('4200', '0', { overspend: null, deviation: null });
  const noCost = parts.figures('4300', '0', { cost: null, foodCost: null, revenueWithoutCost: '4300', overspend: null, deviation: null });
  const closed = parts.nothingYesterday();
  const kinds = [
    ['Считаево', calculating, true, '13', /Считаем себестоимость/],
    ['Бесплановск', noTarget, true, null, /План не задан/],
    ['Тёмный Лог', noCost, true, '13', /Себестоимость неизвестна/],
    ['Тихий Брод', closed, true, '13', /Вчера смен не было/],
    ['Безкассово', closed, false, null, NO_TILL_AT_ALL],
    ['Доброво', parts.figures('4400', '-234.5'), true, '13', /[-−–] ?234,50 ₽/],
  ] as const;
  const cities = kinds.map(([name], index) => ({ id: `${FOREST.id.slice(0, -2)}9${index}`, name }));
  const venues = kinds.flatMap(([name, figures, hasTill, target], index) => [1, 2].map((number) => parts.preparedVenue({ name: `${name}, дом ${number}`, city: cities[index] ?? FOREST, brands: [CANTEEN], figures, hasTill, target }, index * 2 + number + 10)));
  const morning = parts.groupedMorning(venues, { ...calculating, target: null }, cities.map((city, index) => parts.cityPart(city, venues, kinds[index]?.[1] ?? closed, kinds[index]?.[3] ?? null)), [parts.brandPart([CANTEEN], venues, calculating, null)]);
  const pages = await open(page, pageLine, stock, morning);
  for (const [name, figures, , , words] of kinds) {
    const row = await pages.waitForBlock([new RegExp(name), shownVenueCount(2), words, ...(figures.revenue === null ? [] : [shownSum(figures.revenue)])]);
    expect.soft(row.text, `the row of «${name}» alone`).not.toMatch(/, дом \d/);
    expect.soft(row.text, 'what is not known is not 0').not.toMatch(/(?<![\d,])0(,00)? ?(₽|%)/);
  }
});

test('venues without a brand stand together as «Без бренда», and the rows of the example say what the ticket says', async ({ page, pageLine, stock }) => {
  const nameless = [...VENUES.slice(0, 5), ...VENUES.slice(5).map((venue) => ({ ...venue, brandIds: [], brandNames: [] }))];
  const morning = parts.groupedMorning(nameless, GROUP, CITIES, [...BRANDS.slice(0, 2), parts.brandPart([COFFEE], nameless, parts.figures('1100', '800')), parts.brandPart([PIES], nameless, parts.figures('1600', '200')), parts.brandPart([], nameless, parts.figures('2700', '-300'))]);
  const pages = await open(page, pageLine, stock, morning);
  await pages.waitForBlock([new RegExp(LAKE.name), shownVenueCount(1), shownRoubles(2700), shownSaved(300)]);
  await pages.switchButton(BY_BRAND).click();
  await pages.waitForBlock([WITHOUT_BRAND_NAME, shownVenueCount(1), shownRoubles(2700), shownSaved(300)]);
  await (await pages.linkTo('/brands/none')).click();
  await pages.expectHeading(WITHOUT_BRAND_NAME, /вчера/);
});

test('a browser without storage shows the cities, switches to brands and opens a part', async ({ page, pageLine, stock }) => {
  await page.addInitScript(() => {
    for (const name of ['localStorage', 'sessionStorage']) {
      Object.defineProperty(window, name, {
        get() {
          throw new DOMException('no storage here', 'SecurityError');
        },
      });
    }
  });
  const pages = await open(page, pageLine, stock, NETWORK);
  await pages.expectChosenGrouping('cities');
  await pages.switchButton(BY_BRAND).click();
  await pages.expectChosenGrouping('brands');
  await expect.poll(() => pages.partIds('brands')).toEqual(BRANDS.map(({ id }) => id));
  for (const name of [BY_BRAND, 'По городам'] as const) expect((await pages.switchButton(name).boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await (await pages.linkTo(`/brands/${BRANDS[0]?.id}`)).click();
  await pages.expectHeading(/вчера/);
});

test('the morning of a part has its shortages, rises and last count alone; its figures update themselves', async ({ page, pageLine, stock }) => {
  pageLine.answerWith(parts.FULL);
  const pages = pagesOf(stock, page);
  await pages.liveAt(NOW);
  await pages.openPart('cities', FOREST.id);
  await expect.poll(async () => (await pages.card()).text).toMatch(new RegExp(parts.FOREST_ITEM));
  const card = (await pages.card()).text;
  expect(card).toMatch(shownRoubles(111));
  expect(card).toContain(`Склад на Вокзальной, ${first?.name}, ${FOREST.name}`);
  await expect.poll(async () => (await pages.toDo()).text).toMatch(new RegExp(CHICKEN));
  expect((await pages.toDo()).text).toContain(`Склад на Вокзальной, ${first?.name}, ${FOREST.name}`);
  for (const other of [parts.RIVER_ITEM, parts.COMMON_ITEM, parts.COMMON_RISE, RIVER.name, LAKE.name]) await pages.expectNoText(new RegExp(other));

  pageLine.answerWith({ '/api/shortages': parts.NOTHING_MISSING });
  await expect.poll(async () => (await pages.card()).text, { timeout: PAGE_UPDATE_TIMEOUT_MS }).toMatch(/последний раз считали 20 декабря/i);
  pageLine.answerWith({ '/api/shortages': { ...parts.NOTHING_MISSING, lastCounts: [{ venueId: null, at: '2026-12-26T09:20:00.000Z' }] } });
  await expect.poll(async () => (await pages.card()).text, { timeout: PAGE_UPDATE_TIMEOUT_MS }).toMatch(NEVER_COUNTED_HERE);
  pageLine.answerWith({ '/api/morning': parts.groupedMorning(VENUES, GROUP, [parts.cityPart(FOREST, VENUES, parts.figures('10999', '4444')), ...CITIES.slice(1)], BRANDS) });
  await expect.poll(() => pages.brightText(), { timeout: PAGE_UPDATE_TIMEOUT_MS }).toMatch(shownRoubles(4444));
});

test('sales without a venue are told on the whole group only; a part without a shift of its own does not claim that there was none', async ({ page, pageLine, stock }) => {
  const lost = { unassigned: { shiftCount: 2, revenue: '5001.5' } };
  const silent = parts.nothingYesterday();
  const venues = VENUES.map((venue) => (venue.cityId === RIVER.id ? { ...venue, ...silent, days: venue.days } : venue));
  const cities = [CITIES[0], parts.cityPart(RIVER, venues, silent, null), CITIES[2]].filter((city) => city !== undefined);
  const morning = parts.groupedMorning(venues, GROUP, cities, BRANDS, lost);
  const pages = await open(page, pageLine, stock, morning);
  await pages.expectText(/5 001,50 ₽/);

  await pages.openPart('cities', RIVER.id);
  await pages.expectText(SALES_UNSEEN);
  await pages.expectText(PART_OF_SALES);
  expect(await pages.brightText()).not.toMatch(NO_SHIFTS);
  await pages.expectNoText(/5 001,50/);
  await expect(pages.main.locator('a[href="/"]').filter({ hasNotText: ALL_GROUP }).first(), 'the way to the whole screen from the note').toBeVisible();

  await pages.openPart('cities', FOREST.id);
  await pages.expectText(shownRoubles(4500));
  await pages.expectNoText(/5 001,50|не привязана|не относятся/);
});

test('a till that does not answer is told on the morning of a part too', async ({ page, pageLine, stock }) => {
  const unavailable = { state: 'till_unavailable', lastSuccessAt: '2026-12-25T15:20:00.000Z', nextAttemptAt: '2026-12-26T05:05:00.000Z' };
  pageLine.answerWith({ ...parts.FULL, '/api/morning': { ...NETWORK, exchange: unavailable } });
  const pages = pagesOf(stock, page);
  await pages.liveAt(NOW);
  for (const [grouping, id] of [['cities', FOREST.id], ['brands', parts.BOTH_SET]] as const) {
    await pages.openPart(grouping, id);
    await pages.expectText(/Последний раз касса отвечала/);
  }
});

const UNKNOWN = '01990000-0000-4000-8000-00000000dead';
for (const [grouping, missing, known] of [['cities', NO_CITY, FOREST.id], ['brands', NO_BRAND, parts.BOTH_SET]] as const) {
  test(`${grouping}: an address of nothing says so and leads back; a server or a database that is away is not «нет»`, async ({ page, pageLine, stock }) => {
    pageLine.answerWith(parts.FULL);
    const pages = pagesOf(stock, page);
    await pages.liveAt(NOW);
    const release = pageLine.hold();
    const go = (path: string) => openPage(page, `${stock.system.webUrl}${grouping}/${path}`);
    await go(known);
    await pages.expectText(LOADING);
    await pages.expectNoText(missing);
    release();
    await pages.expectText(/вчера/);
    await pages.expectNoText(missing);

    // For a brand also a set that occurs no longer.
    for (const id of grouping === 'brands' ? [UNKNOWN, `${CANTEEN.id}+${COFFEE.id}`] : [UNKNOWN]) {
      await go(id);
      await pages.expectText(missing);
      await expect(pages.main.getByRole('link', { name: ALL_GROUP })).toHaveAttribute('href', '/');
      await pages.expectNoText(/₽|%/);
    }
    await go(`${UNKNOWN}/shortages`);
    await pages.expectText(missing);
    for (const [trouble, said] of [['server silent', SERVER_SILENT], ['database down', DATABASE_DOWN]] as const) {
      pageLine.breakFor('questions', trouble);
      await go(known);
      await pages.expectText(said, PAGE_UPDATE_TIMEOUT_MS + 10_000);
      await pages.expectNoText(missing);
      pageLine.repair();
    }
  });
}

test('the morning of a set of brands names it and its day, and its venues lead to their days', async ({ page, pageLine, stock }) => {
  pageLine.answerWith(parts.FULL);
  const pages = pagesOf(stock, page);
  await pages.liveAt(NOW);
  await pages.openPart('brands', parts.BOTH_SET);
  await pages.expectHeading(/^Пироги и точка \+ Самовар: вчера, /, new RegExp(`${Number(DAY.slice(-2))} декабря`));
  await (await pages.linkTo(`/venues/${VENUES[1]?.id}/${DAY}`)).click();
  await expect(page).toHaveURL(`${stock.system.webUrl}venues/${VENUES[1]?.id}/${DAY}`);
});
