import type { Page } from '@playwright/test';

import type { PageLine } from '../../support/page-line.js';
import { PartsPages, shownRoubles, shownVenueCount } from '../../support/parts-pages.js';
import { DAY } from '../../support/prepared-morning.js';
import * as parts from '../../support/prepared-parts.js';
import { NOW } from '../../support/prepared-shortages.js';
import { findNeedlessWraps, findSmallButtons, measureBackgroundBrightness, measureCardRows, measureEdges, measureTextContrast, measureWidth, MIN_CONTRAST, PHONE_WIDTH } from '../../support/readability.js';
import { expect, test } from '../../support/sales-system.js';
import type { StockSystem } from '../../support/stock-system.js';

/** The rows of the parts and the pages of one part with the longest names, on a phone and in wide windows, in both themes. */
test.describe.configure({ mode: 'default', timeout: 120_000 });
test.use({ timezoneId: 'Europe/Moscow' });

/** Names of 100 characters, as long as they may be. */
const long = (beginning: string) => beginning.padEnd(100, ' очень длинное название').slice(0, 100).trim();
const LONG_CITY = { id: parts.FOREST.id, name: long('Новоприозёрск-на-Дальней-Протоке') };
const LONG_BRANDS = [
  { id: parts.CANTEEN.id, name: long('Самоварнаяблиннаяпирожковаязакусочная') },
  { id: parts.PIES.id, name: long('Пироги и точка') },
];
const VENUES = [1, 2].map((number) =>
  parts.preparedVenue({ name: long(`Семейное кафе номер ${number}`), city: LONG_CITY, brands: LONG_BRANDS, figures: parts.figures('99999999.99', '88888888.88') }, number),
);
const OTHER = parts.preparedVenue({ name: 'Кафе', city: parts.LAKE, brands: [parts.COFFEE], figures: parts.figures('1000', '-100') }, 3);
const ALL = [...VENUES, OTHER];
const FIGURES = parts.figures('199999999.98', '177777777.76');
const LONG_MORNING = parts.groupedMorning(ALL, parts.GROUP, [parts.cityPart(LONG_CITY, ALL, FIGURES), parts.cityPart(parts.LAKE, ALL, parts.figures('1000', '-100'))], [parts.brandPart(LONG_BRANDS, ALL, FIGURES), parts.brandPart([parts.COFFEE], ALL, parts.figures('1000', '-100'))]);
const SHORTAGES = {
  ...parts.SHORTAGES,
  warehouses: parts.SHORTAGES.warehouses.map((warehouse, index) => (index === 2 ? { ...warehouse, venueId: VENUES[0]?.id ?? '', warehouseName: long('Склад'), venueName: VENUES[0]?.name ?? '', cityName: LONG_CITY.name } : warehouse)),
};
const TO_DEAL_WITH = { ...parts.TO_DEAL_WITH, priceRises: parts.TO_DEAL_WITH.priceRises.map((rise, index) => (index === 0 ? { ...rise, venueId: VENUES[0]?.id ?? '', warehouseName: long('Склад'), venueName: VENUES[0]?.name ?? '', cityName: LONG_CITY.name } : rise)) };
const ANSWERS = { '/api/morning': LONG_MORNING, '/api/shortages': SHORTAGES, '/api/to-deal-with': TO_DEAL_WITH };

const VIEWS: Readonly<Record<string, (pages: PartsPages) => Promise<void>>> = {
  'the list by city': async (pages) => {
    await pages.openMorning();
    await pages.expectText(shownVenueCount(2));
  },
  'the morning of a city': async (pages) => {
    await pages.openPart('cities', LONG_CITY.id);
    await pages.expectText(shownRoubles(111));
  },
  'the shortages of a city': async (pages) => {
    await pages.openPart('cities', LONG_CITY.id, 'shortages');
    await pages.expectText(new RegExp(parts.FOREST_ITEM));
  },
  'the price rises of a city': async (pages) => {
    await pages.openPart('cities', LONG_CITY.id, 'price-rises');
    await pages.expectText(new RegExp(parts.FOREST_RISE));
  },
};

async function prepare(page: Page, pageLine: PageLine, stock: StockSystem): Promise<PartsPages> {
  pageLine.answerWith(ANSWERS);
  const pages = new PartsPages(page, stock.system.webUrl);
  await pages.liveAt(NOW);
  return pages;
}

const keep = async (page: Page, name: string) => test.info().attach(name, { body: await page.screenshot({ fullPage: true, animations: 'disabled' }), contentType: 'image/png' });

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`a phone of ${PHONE_WIDTH} px, ${scheme}`, () => {
    test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true, colorScheme: scheme });

    test('nothing scrolls sideways, every text can be read and every button can be hit', async ({ page, pageLine, stock }) => {
      const pages = await prepare(page, pageLine, stock);
      for (const [what, show] of Object.entries(VIEWS)) {
        await show(pages);
        const { viewportWidth, contentWidth, cutTexts } = await measureWidth(page);
        expect.soft(contentWidth, `${what}: no horizontal scroll`).toBeLessThanOrEqual(viewportWidth);
        expect.soft(cutTexts, `${what}: no text outside of the window`).toEqual([]);
        expect.soft(await findSmallButtons(page), `${what}: small buttons`).toEqual([]);
        const weak = (await measureTextContrast(page)).filter(({ ratio }) => ratio < MIN_CONTRAST);
        expect.soft(weak, `${what}: contrast`).toEqual([]);
        const brightness = await measureBackgroundBrightness(page);
        if (scheme === 'dark') expect.soft(brightness, what).toBeLessThan(96);
        else expect.soft(brightness, what).toBeGreaterThan(160);
        await keep(page, `${what}, ${scheme}`);
      }
    });
  });
}

test.describe('the order on a phone', () => {
  test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true });

  test('the name of a part, then its figures with their names, then its venues', async ({ page, pageLine, stock }) => {
    pageLine.answerWith({ ...parts.FULL });
    const pages = new PartsPages(page, stock.system.webUrl);
    await pages.liveAt(NOW);
    await pages.openMorning();
    const row = await pages.waitForBlock([new RegExp(parts.FOREST.name), shownVenueCount(4), shownRoubles(10_400), shownRoubles(4500)]);
    for (const name of [/выручка/i, /фудкост/i, /переплат/i]) expect.soft(row.text, 'a figure has its name').toMatch(name);
    expect(row.text.indexOf(parts.FOREST.name), 'the name comes first').toBeLessThan(row.text.search(shownRoubles(10_400)));
    // The bright card may name a venue too, so its row is found by where it leads.
    const below = await pages.venueLink(parts.VENUES[0]?.id ?? '', DAY).last().boundingBox();
    // The figures stand inside of the row that leads to the part.
    const own = await (await pages.linkTo(`/cities/${parts.FOREST.id}`)).boundingBox();
    expect(below?.y, 'the venues are below the figures of their part').toBeGreaterThanOrEqual(own ? own.y + own.height : Number.POSITIVE_INFINITY);
    const next = await (await pages.linkTo(`/cities/${parts.RIVER.id}`)).boundingBox();
    expect(next?.y, 'and above the next part').toBeGreaterThan(below?.y ?? Number.POSITIVE_INFINITY);
  });
});

for (const width of [1024, 1440]) {
  test.describe(`a window of ${width} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('everything is as wide as the header, and no text wraps beside an empty place', async ({ page, pageLine, stock }) => {
      const pages = await prepare(page, pageLine, stock);
      for (const [what, show] of Object.entries(VIEWS)) {
        await show(pages);
        const { header, content } = await measureEdges(page);
        expect.soft(Math.abs(content.left - header.left), `${what}: left edges`).toBeLessThanOrEqual(1.5);
        expect.soft(Math.abs(content.right - header.right), `${what}: right edges`).toBeLessThanOrEqual(1.5);
        const narrow = (await measureCardRows(page)).filter(({ left, right }) => Math.abs(left - header.left) > 1.5 || Math.abs(right - header.right) > 1.5);
        expect.soft(narrow, `${what}: every card or row of cards is as wide as the header`).toEqual([]);
        const { viewportWidth, contentWidth, cutTexts } = await measureWidth(page);
        expect.soft(contentWidth, `${what}: no horizontal scroll`).toBeLessThanOrEqual(viewportWidth);
        expect.soft(cutTexts, `${what}: no text outside of the window`).toEqual([]);
        expect.soft(await findNeedlessWraps(page), `${what}: needless wraps`).toEqual([]);
        await keep(page, `${what}, ${width}`);
      }
    });
  });
}
