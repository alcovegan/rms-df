import type { Locator, Page } from '@playwright/test';

import { ArrivalPages, MOSCOW, together, typed, wholeMinute } from '../../support/arrival-pages.js';
import { databaseClock } from '../../support/database.js';
import type { PageLine } from '../../support/page-line.js';
import { giveOwnClock } from '../../support/phone-clock.js';
import { PHONE_WIDTH } from '../../support/readability.js';
import type { Shop } from '../../support/sales-system.js';
import { expect, test } from '../../support/shortages-system.js';
import { ANNA } from '../../support/stock-system.js';
import { SERVER_SILENT } from '../../support/app-page.js';

/** Which moment is sent, and which one is a mistake. The clock on the wall of the reader is not that of the server. */
test.describe.configure({ mode: 'default', timeout: 60_000 });
test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true, timezoneId: MOSCOW });

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const SILENT_SERVER_TIMEOUT_MS = 20_000;

/** A form in which only the moment is still open. */
async function filled(shop: Shop, page: Page): Promise<ArrivalPages> {
  const chicken = await shop.goods();
  const pages = new ArrivalPages(page, shop.trade.stock.system.webUrl);
  await pages.open('stock/receipt');
  await pages.fillReceipt(ANNA, shop.warehouse, { item: chicken, quantity: '9,5', price: '360' });
  return pages;
}

function sentMoments(line: PageLine): string[] {
  return line.sent.map(({ body }) => String(body['happenedAt']));
}

/** The press that must not send anything: a page may also let nobody press the button. */
async function press(pages: ArrivalPages): Promise<void> {
  if (await pages.mainButton.isEnabled()) await pages.mainButton.tap();
}

/** Counted by hand: what the clock on the wall shows there, and the same moment in UTC. */
for (const [timeZone, local, moment] of [
  ['Asia/Vladivostok', '2026-02-10T06:15', '2026-02-09T20:15:00.000Z'],
  ['America/St_Johns', '2026-02-09T22:15', '2026-02-10T01:45:00.000Z'],
  // The offset belongs to the day of the arrival and not to today.
  ['Europe/Berlin', '2026-01-15T00:30', '2026-01-14T23:30:00.000Z'],
  ['Europe/Berlin', '2026-07-15T00:30', '2026-07-14T22:30:00.000Z'],
] as const) {
  test.describe(`a phone in ${timeZone}`, () => {
    test.use({ timezoneId: timeZone });

    test(`${local} there is ${moment}`, async ({ page, pageLine, shop, stock }) => {
      const pages = await filled(shop, page);
      await pages.cameAt(local);
      await pages.mainButton.tap();

      const [, month = '', day = ''] = local.slice(0, 10).split('-');
      const shownDay = new Date(Date.UTC(2026, Number(month) - 1, Number(day))).toLocaleDateString('ru-RU', { timeZone: 'UTC', day: 'numeric', month: 'long' });
      const time = local.slice(11).replace(/^0/, '0?');
      await pages.expectText(together(/привезли/i, new RegExp(`(?<!\\d)${shownDay}[^\\d]{0,8}( \\d{4}[^\\d]{0,8})?${time}(?!\\d)`)));
      expect(sentMoments(pageLine)).toEqual([moment]);
      const [entry] = (await stock.api.auditLog()).filter(({ warehouseName }) => warehouseName === shop.warehouse.name);
      expect(new Date(entry?.happenedAt ?? '').toISOString()).toBe(moment);
    });
  });
}

test('a moment that has not come yet is a mistake beside the field, also within the five minutes that the server forgives, and nothing is sent', async ({ page, pageLine, shop, stock }) => {
  const pages = await filled(shop, page);
  await pages.chooseWhen('earlier');
  const calm = await pages.textsNearMoment();
  // Two whole minutes: the current one has begun already.
  for (const [what, ahead] of [['in two minutes', 2 * MINUTE_MS], ['tomorrow', 24 * HOUR_MS]] as const) {
    await pages.typeMoment(typed(new Date(Date.now() + ahead).toISOString()));
    await press(pages);
    await expect.poll(() => pages.newsNearMoment(calm), `a message about ${what}`).toMatch(/будущ|наступи|позже|ещё не|не позднее|прошедш|прошло|впереди/i);
    expect(sentMoments(pageLine), what).toEqual([]);
  }

  const now = typed(new Date(Date.now()).toISOString());
  await pages.typeMoment(now);
  await pages.mainButton.tap();

  await expect.poll(() => stock.onlyRow(shop.warehouse), 'this very minute has begun, so it is not ahead').toMatchObject({ quantity: '9.5' });
  expect(sentMoments(pageLine).map((moment) => typed(moment))).toEqual([now]);
});

for (const [what, offsetMs] of [['two hours fast', 2 * HOUR_MS], ['two hours slow', -2 * HOUR_MS]] as const) {
  test(`a phone that is ${what}: the server knows what the future is`, async ({ page, pageLine, shop, stock }) => {
    await giveOwnClock(page, offsetMs);
    const pages = await filled(shop, page);
    await pages.chooseWhen('earlier');
    const calm = await pages.textsNearMoment();
    // To a fast phone this is an hour ago.
    await pages.typeMoment(typed(new Date(Date.now() + HOUR_MS).toISOString()));
    await press(pages);
    await expect.poll(() => pages.newsNearMoment(calm)).toMatch(/[а-яё]{3,}/i);
    expect(sentMoments(pageLine)).toEqual([]);

    // And to a slow one this is in the future.
    const came = new Date(Date.now() - 10 * MINUTE_MS).toISOString();
    await pages.typeMoment(typed(came));
    await pages.expectNoText(/через \d|[-−]\d+ (мин|час)|NaN|Invalid/i);
    await pages.mainButton.tap();

    await expect.poll(() => stock.onlyRow(shop.warehouse)).toMatchObject({ quantity: '9.5' });
    expect(sentMoments(pageLine)).toEqual([wholeMinute(came)]);
  });
}

test('who comes back to «Сейчас» records now, whatever they had typed before', async ({ page, pageLine, shop, stock }) => {
  const pages = await filled(shop, page);
  await pages.cameAt(typed(shop.iso(300)));
  await pages.chooseWhen('now');
  await expect(pages.shownMomentFields, 'there is nothing to type now').toHaveCount(0);
  await pages.mainButton.tap();

  await expect.poll(() => stock.onlyRow(shop.warehouse)).toMatchObject({ quantity: '9.5' });
  expect(Math.abs(Date.parse(sentMoments(pageLine)[0] ?? '') - databaseClock(stock.container))).toBeLessThan(MINUTE_MS);
  await pages.expectNoText(/привезли \d/i);
});

test('«Раньше» without a moment is a mistake beside the field, and the fields are empty at first', async ({ page, pageLine, shop }) => {
  const pages = await filled(shop, page);
  await pages.chooseWhen('earlier');
  expect(await pages.moment()).toBe('');
  const calm = await pages.textsNearMoment();

  await press(pages);

  await expect.poll(() => pages.newsNearMoment(calm)).toMatch(/[а-яё]{3,}/i);
  expect(sentMoments(pageLine)).toEqual([]);
});

test('a year before 2000 is a mistake of the hand: named beside the field, and nothing is sent', async ({ page, pageLine, shop, stock }) => {
  const pages = await filled(shop, page);
  await pages.chooseWhen('earlier');
  const calm = await pages.textsNearMoment();
  // Whoever types 26 for the year gets the year 26.
  for (const mistake of ['0026-12-27T08:30', '1999-12-31T12:00']) {
    await pages.typeMoment(typed(shop.iso(300)));
    await pages.typeMoment(mistake);
    await press(pages);
    const message = async () => (await pages.newsNearMoment(calm)).replaceAll(/[^.]*назад/gi, '');
    await expect.poll(message, mistake).toMatch(/год|раньше|провер|2000|давно/i);
    expect(sentMoments(pageLine), mistake).toEqual([]);
  }

  await pages.typeMoment('2000-01-02T12:00');
  await pages.mainButton.tap();
  await expect.poll(() => stock.onlyRow(shop.warehouse)).toMatchObject({ quantity: '9.5' });
  expect(sentMoments(pageLine)).toEqual(['2000-01-02T09:00:00.000Z']);
});

/** What the field tells a program: nothing, as if nobody had touched it. */
function looksEmpty(field: Locator): Promise<boolean> {
  return field.evaluate((element: HTMLInputElement) => element.value === '' && element.validity.badInput);
}

/** From 31 January one month on. Whether the day or the month comes first depends on the browser. */
async function typeThirtyFirstOfFebruary(pages: ArrivalPages, field: Locator): Promise<void> {
  for (const partsBefore of [0, 1]) {
    await pages.typeMoment('2026-01-31T10:00');
    await field.blur();
    await field.focus();
    for (let part = 0; part < partsBefore; part += 1) await field.press('ArrowRight');
    await field.press('ArrowUp');
    if (await looksEmpty(field)) return;
  }
  throw new Error('This browser has another way to change a month');
}

const NO_DAYS: Readonly<Record<string, (pages: ArrivalPages, field: Locator) => Promise<void>>> = {
  'only the first part of a day': async (pages, field) => {
    await field.focus();
    await pages.page.keyboard.type('05');
  },
  '31 February': typeThirtyFirstOfFebruary,
};

for (const [what, type] of Object.entries(NO_DAYS)) {
  test(`${what} is a mistake beside the field and never a receipt of now`, async ({ page, pageLine, shop }) => {
    const pages = await filled(shop, page);
    await pages.chooseWhen('earlier');
    const calm = await pages.textsNearMoment();
    const field = pages.momentFields.first();
    await type(pages, field);
    expect(await looksEmpty(field), 'to a program the field looks empty').toBe(true);

    await press(pages);

    await expect.poll(() => pages.newsNearMoment(calm)).toMatch(/[а-яё]{3,}/i);
    expect(sentMoments(pageLine)).toEqual([]);
  });
}

test('without the time of the server nothing is sent, and everything that was typed stays', async ({ page, pageLine, shop, stock }) => {
  const pages = await filled(shop, page);
  const came = shop.iso(300);
  await pages.cameAt(typed(came));

  pageLine.breakFor('questions', 'server silent');
  await pages.mainButton.tap();
  await pages.expectText(SERVER_SILENT, SILENT_SERVER_TIMEOUT_MS);
  expect(sentMoments(pageLine), 'nobody knows whether this is the future').toEqual([]);
  pageLine.repair();
  await expect.poll(() => pages.isWhenOpen()).toBe(true);
  expect(await pages.chosenWhen()).toBe('earlier');
  expect(await pages.moment()).toBe(typed(came));
  await pages.mainButton.tap();

  await expect.poll(() => stock.onlyRow(shop.warehouse)).toMatchObject({ quantity: '9.5' });
  expect(sentMoments(pageLine)).toEqual([wholeMinute(came)]);
});
