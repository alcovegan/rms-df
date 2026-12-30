import type { Page, Route } from '@playwright/test';

import { plainSpaces } from '../../support/app-page.js';
import { expect, shareSystem, test } from '../../support/fixtures.js';
import { isVersionRequest, STATUS_REQUEST, VERSION_REQUEST } from '../../support/open-page.js';
import {
  findSmallButtons,
  measureCardRows,
  measureEdges,
  measureTextContrast,
  measureWidth,
  MIN_CONTRAST,
  PHONE_WIDTH,
} from '../../support/readability.js';
import { PAGE_UPDATE_TIMEOUT_MS, StatusPage } from '../../support/status-page.js';
import { VERSION, VERSION_TIME } from '../../support/version-api.js';

/** The line with the version on the page «Система». */
const NEXT_VERSION = 'c0ffee0123456789abcdef0123456789abcdef01';
const NEXT_VERSION_TIME = '2027-01-02T03:04:05.000Z';
/** Of any version, also one that is only half there. */
const ANY_VERSION = /верси/i;
/** Long enough for the page to ask twice more. */
const TWO_QUESTIONS_MS = 5_000;
const EDGE_TOLERANCE = 1.5;
const COLOR_SCHEMES = ['light', 'dark'] as const;

test.describe.configure({ mode: 'default', timeout: 90_000 });

const runningSystem = shareSystem({ environment: { RMS_VERSION: VERSION, RMS_VERSION_TIME: VERSION_TIME } });

const databaseDown = (route: Route) => route.fulfill({ status: 503, json: { error: 'database_unavailable' } });

async function pageText(page: Page): Promise<string> {
  return plainSpaces(await page.locator('body').innerText());
}

function expectLine(page: Page, line: string): Promise<void> {
  return expect.poll(() => pageText(page), { timeout: PAGE_UPDATE_TIMEOUT_MS }).toContain(line);
}

async function openSystemPage(page: Page): Promise<StatusPage> {
  const statusPage = new StatusPage(page);
  await statusPage.open(runningSystem().statusPageUrl);
  return statusPage;
}

test.describe('what the line says', () => {
  // The version is of 21:05 in London: in one of these places it is still the same day, in the other already the next one.
  const places = {
    'Europe/Moscow': 'Версия 776b49a от 31 декабря 2026, 00:05',
    'America/New_York': 'Версия 776b49a от 30 декабря 2026, 16:05',
  };
  for (const [timezoneId, line] of Object.entries(places)) {
    test.describe(timezoneId, () => {
      test.use({ timezoneId });

      test('the beginning of the number and the time by the clock of the browser', async ({ page }) => {
        const statusPage = await openSystemPage(page);
        await statusPage.expectState('working');

        await expectLine(page, line);
        await test.info().attach('page', { body: await page.screenshot(), contentType: 'image/png' });
      });
    });
  }

  test('the whole number is in the title of the line', async ({ page }) => {
    await openSystemPage(page);

    const line = page.locator(`[title*="${VERSION}"]`);
    await expect(line).toHaveCount(1);
    await expect(line).toBeVisible();
    await expect(line).toContainText(VERSION.slice(0, 7));
    expect(await pageText(page), 'nobody has to read forty digits').not.toContain(VERSION);
  });

  test('it is there while the database is away', async ({ page }) => {
    await page.route(STATUS_REQUEST, databaseDown);
    const statusPage = await openSystemPage(page);

    await statusPage.expectState('databaseDown');
    await expectLine(page, 'Версия 776b49a от');
  });
});

test.describe('without a version', () => {
  test('in development there is no line and no error', async ({ page }) => {
    await page.route(VERSION_REQUEST, (route) => route.fulfill({ json: { version: null, versionTime: null } }));
    const answered = page.waitForResponse(VERSION_REQUEST);
    const statusPage = await openSystemPage(page);
    await answered;
    await statusPage.expectState('working');
    await page.waitForTimeout(TWO_QUESTIONS_MS);

    await statusPage.expectState('working');
    expect(await pageText(page)).not.toMatch(ANY_VERSION);
    expect(await pageText(page)).not.toMatch(/null|undefined|invalid/i);
  });

  const troubles: Record<string, (route: Route) => Promise<void>> = {
    'nobody answers': (route) => route.abort('connectionrefused'),
    'the server has failed': (route) => route.fulfill({ status: 500, json: { error: 'internal_error' } }),
    'a proxy answers': (route) => route.fulfill({ status: 502, contentType: 'text/plain', body: '' }),
    'an older server does not know the address': (route) => route.fulfill({ status: 404, json: { error: 'not_found' } }),
    'a page comes instead of data': (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><p>RMS' }),
    'something else comes': (route) => route.fulfill({ json: { version: 7, versionTime: 'yesterday' } }),
    'the answer never comes': async () => {},
  };
  for (const [trouble, answer] of Object.entries(troubles)) {
    test(`${trouble}: the page works as before, only the line is missing`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.route(VERSION_REQUEST, answer);
      const asked = page.waitForRequest(isVersionRequest);
      const statusPage = await openSystemPage(page);
      await asked;

      await statusPage.expectState('working');
      const first = await statusPage.shownTime();
      await expect.poll(() => statusPage.shownTime(), { timeout: PAGE_UPDATE_TIMEOUT_MS }).toBeGreaterThan(first);
      expect(await pageText(page)).not.toMatch(ANY_VERSION);

      await page.route(STATUS_REQUEST, databaseDown);
      await statusPage.expectState('databaseDown');
      expect(await pageText(page)).not.toMatch(ANY_VERSION);
      expect(errors).toEqual([]);
    });
  }
});

test('an open page learns about a new version by itself', async ({ page }) => {
  const statusPage = await openSystemPage(page);
  await expectLine(page, 'Версия 776b49a от');
  await statusPage.markAsLoadedOnce();

  await page.route(VERSION_REQUEST, (route) => route.fulfill({ json: { version: NEXT_VERSION, versionTime: NEXT_VERSION_TIME } }));

  await expectLine(page, 'Версия c0ffee0 от');
  expect(await pageText(page)).not.toContain('776b49a');
  await statusPage.expectNotReloaded();
});

test.describe('S51: the line can be read', () => {
  const states = { working: undefined, databaseDown } as const;

  for (const colorScheme of COLOR_SCHEMES) {
    for (const [state, answer] of Object.entries(states)) {
      test.describe(`${colorScheme} theme, ${state}`, () => {
        test.use({
          colorScheme,
          timezoneId: 'Europe/Moscow',
          viewport: { width: PHONE_WIDTH, height: 740 },
          isMobile: true,
          hasTouch: true,
          contextOptions: { reducedMotion: 'reduce' },
        });

        test(`at ${PHONE_WIDTH} px`, async ({ page }) => {
          if (answer) await page.route(STATUS_REQUEST, answer);
          // The longest month there is.
          await page.route(VERSION_REQUEST, (route) => route.fulfill({ json: { version: VERSION, versionTime: '2026-09-28T18:44:00.000Z' } }));
          const statusPage = await openSystemPage(page);
          await statusPage.expectState(state === 'working' ? 'working' : 'databaseDown');
          await expectLine(page, 'Версия 776b49a от 28 сентября 2026, 21:44');

          const width = await measureWidth(page);
          expect.soft(width.contentWidth, 'no horizontal scroll').toBeLessThanOrEqual(PHONE_WIDTH);
          expect.soft(width.cutTexts, 'no text outside of the screen').toEqual([]);
          expect.soft(await findSmallButtons(page), 'buttons smaller than 44x44').toEqual([]);
          const contrasts = await measureTextContrast(page);
          expect.soft(contrasts.filter(({ ratio }) => ratio < MIN_CONTRAST), 'text with low contrast').toEqual([]);
          await test.info().attach('page', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
        });
      });
    }
  }

  test.describe('in a wide window', () => {
    test.use({ viewport: { width: 1440, height: 900 } });

    test('the content still stands exactly below the header', async ({ page }) => {
      const statusPage = await openSystemPage(page);
      await statusPage.expectState('working');
      await expectLine(page, 'Версия 776b49a от');

      const { header, content } = await measureEdges(page);
      expect(Math.abs(content.left - header.left)).toBeLessThanOrEqual(EDGE_TOLERANCE);
      expect(Math.abs(content.right - header.right)).toBeLessThanOrEqual(EDGE_TOLERANCE);
      for (const row of await measureCardRows(page)) {
        expect(Math.abs(row.left - header.left)).toBeLessThanOrEqual(EDGE_TOLERANCE);
        expect(Math.abs(row.right - header.right)).toBeLessThanOrEqual(EDGE_TOLERANCE);
      }
      await test.info().attach('page', { body: await page.screenshot(), contentType: 'image/png' });
    });
  });
});
