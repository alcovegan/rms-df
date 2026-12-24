import type { Page, Route } from '@playwright/test';

import { shiftClock } from '../../support/clock.js';
import { countTables, databaseClock, dumpDatabase, leaveMark, query, readMark } from '../../support/database.js';
import { publishedPorts } from '../../support/docker.js';
import { expect, shareSystem, test } from '../../support/fixtures.js';
import { openPage, STATUS_REQUEST } from '../../support/open-page.js';
import { acceptsConnections, findExternalAddresses, listenersOf, listListeners } from '../../support/ports.js';
import {
  findSmallButtons,
  measureBackgroundBrightness,
  measureTextContrast,
  measureWidth,
  MIN_CONTRAST,
  PHONE_WIDTH,
} from '../../support/readability.js';
import { databaseTimeOf, requestStatus } from '../../support/status-api.js';
import { HEADINGS, PAGE_UPDATE_TIMEOUT_MS, type PageState, StatusPage } from '../../support/status-page.js';

/**
 * Scenarios that share one running system and leave it as it was.
 *
 * Three clocks tell where a time comes from: the database keeps the real one, all Node processes of the system
 * (so the web server too) live three hours ahead, the browser lives five hours behind.
 */
const HOUR_MS = 3_600_000;
const SERVER_CLOCK_OFFSET_MS = 3 * HOUR_MS;
const BROWSER_CLOCK_OFFSET_MS = -5 * HOUR_MS;
/** Rounding to milliseconds on both sides. */
const ROUNDING_MS = 2;
const POSTGRES_MAJOR_VERSION = 19;
const COLOR_SCHEMES = ['light', 'dark'] as const;

test.describe.configure({ mode: 'default', timeout: 90_000 });

const runningSystem = shareSystem({ nodeClockOffsetMs: SERVER_CLOCK_OFFSET_MS });

test.describe('time from the database', () => {
  test('the server really runs with a wrong clock, otherwise the next scenarios prove nothing', async () => {
    const listeners = await listenersOf(runningSystem().ports.server);

    expect(listeners).toHaveLength(1);
    expect(runningSystem().pidsWithShiftedClock()).toEqual(expect.arrayContaining(listeners));
  });

  test('the API returns the current time of the database, not of the web server', async () => {
    const { databaseContainer, statusUrl } = runningSystem();

    const before = databaseClock(databaseContainer);
    const answer = await requestStatus(statusUrl);
    const after = databaseClock(databaseContainer);

    expect(answer.status).toBe(200);
    expect(databaseTimeOf(answer)).toBeGreaterThanOrEqual(before - ROUNDING_MS);
    expect(databaseTimeOf(answer)).toBeLessThanOrEqual(after + ROUNDING_MS);
  });

  test('the page shows "Система работает" and the time of the database, not of the browser', async ({ page }) => {
    const { databaseContainer, statusPageUrl } = runningSystem();
    const statusPage = new StatusPage(page);
    await page.addInitScript(shiftClock, BROWSER_CLOCK_OFFSET_MS);

    const before = databaseClock(databaseContainer);
    await statusPage.open(statusPageUrl);
    await statusPage.expectState('working');
    const shownTime = await statusPage.shownTime();
    const after = databaseClock(databaseContainer);

    expect(shownTime).toBeGreaterThanOrEqual(before - ROUNDING_MS);
    expect(shownTime).toBeLessThanOrEqual(after + ROUNDING_MS);
    await test.info().attach('page', { body: await page.screenshot(), contentType: 'image/png' });
  });

  test('a person can read the same time on the page', async ({ page }) => {
    const statusPage = new StatusPage(page);
    await statusPage.open(runningSystem().statusPageUrl);
    await statusPage.expectState('working');

    // Both values come from one element at one moment. Only minutes are compared: they do not depend on the time zone.
    const { machine, human } = await statusPage.time.evaluate((element) => ({
      machine: element.getAttribute('datetime') ?? '',
      human: element.textContent ?? '',
    }));

    const minutes = String(new Date(machine).getUTCMinutes()).padStart(2, '0');
    expect(human).toMatch(new RegExp(`(^|\\D)\\d{1,2}:${minutes}(\\D|$)`));
  });

  test('the time on the page moves forward without a reload', async ({ page }) => {
    const statusPage = new StatusPage(page);
    await statusPage.open(runningSystem().statusPageUrl);
    await statusPage.expectState('working');
    await statusPage.markAsLoadedOnce();
    const first = await statusPage.shownTime();

    await expect.poll(() => statusPage.shownTime(), { timeout: PAGE_UPDATE_TIMEOUT_MS }).toBeGreaterThan(first);

    await statusPage.expectNotReloaded();
  });
});

test.describe('ports and Docker project', () => {
  test('the overridden DATABASE_PORT leads to the database of this system', async () => {
    const { databaseContainer, ports } = runningSystem();

    expect(await acceptsConnections(ports.database, '127.0.0.1')).toBe(true);
    // The server and the web page are reached through the overridden PORT and WEB_PORT in every scenario of this file.
    expect(databaseContainer).not.toBe('');
  });

  test('the database is PostgreSQL 19', () => {
    const version = Number(query(runningSystem().databaseContainer, 'show server_version_num'));

    expect(Math.floor(version / 10_000)).toBe(POSTGRES_MAJOR_VERSION);
  });

  test('every program listens on its own port and only for this machine', async () => {
    const system = runningSystem();
    const pids = new Set(system.processes().map(({ pid }) => pid));
    const listeners = (await listListeners()).filter(({ pid }) => pids.has(pid));

    const ports = listeners.map(({ port }) => port);
    expect(ports).toEqual(expect.arrayContaining([system.ports.server, system.ports.web]));
    const knownPorts: readonly number[] = Object.values(system.ports);
    expect(
      ports.filter((port) => !knownPorts.includes(port)),
      'ports that are missing in PORT_VARIABLES of scenarios/support/system.ts',
    ).toEqual([]);
    expect(listeners.filter(({ address }) => address !== '127.0.0.1')).toEqual([]);
    expect(publishedPorts(system.databaseContainer)).toEqual([`127.0.0.1:${system.ports.database}`]);
  });

  test('nothing answers on the network addresses of this machine', async () => {
    const reachable: string[] = [];
    // A machine without a network has no such address, then the scenario above alone says that nobody can come in.
    for (const address of await findExternalAddresses()) {
      for (const [program, port] of Object.entries(runningSystem().ports)) {
        if (await acceptsConnections(port, address)) reachable.push(`${program} on ${address}:${port}`);
      }
    }

    expect(reachable).toEqual([]);
  });
});

test.describe('migrations', () => {
  test('"pnpm dev" has already created the structure, and "pnpm db:migrate" run twice changes nothing', async () => {
    const system = runningSystem();
    const { databaseContainer } = system;
    leaveMark(databaseContainer, 'kept by migrations');
    const before = dumpDatabase(databaseContainer);
    expect(countTables(databaseContainer), 'migrations leave at least their own journal').toBeGreaterThan(0);

    const first = await system.runCommand('db:migrate');
    const second = await system.runCommand('db:migrate');

    expect(first.exitCode, first.output).toBe(0);
    expect(second.exitCode, second.output).toBe(0);
    expect(readMark(databaseContainer)).toBe('kept by migrations');
    expect(dumpDatabase(databaseContainer)).toBe(before);
  });
});

test.describe('address of the page', () => {
  test('the start page leads to the page "Система работает"', async ({ page }) => {
    const system = runningSystem();
    const statusPage = new StatusPage(page);
    await statusPage.open(system.webUrl);

    await expect(page).toHaveURL(system.statusPageUrl);
    await statusPage.expectState('working');
  });
});

test.describe('states of the page', () => {
  test('while the first answer is on its way, the page says that it is loading', async ({ page }) => {
    const statusPage = new StatusPage(page);
    const held = await holdStatusRequests(page);
    await statusPage.open(runningSystem().statusPageUrl);
    await held.firstRequest;

    await expect(page.locator('body')).toContainText(/[а-яё]{3,}/i);
    const loadingLines = await statusPage.visibleLines();
    for (const text of Object.values(HEADINGS)) await expect(page.getByText(text)).toHaveCount(0);

    held.release();
    await statusPage.expectState('working');
    const finalLines = await statusPage.visibleLines();
    expect(
      loadingLines.filter((line) => !finalLines.includes(line)),
      'some text is shown only while loading',
    ).not.toEqual([]);
  });

  test('without a connection to the server the page says so, gives advice and recovers by itself', async ({ page }) => {
    const statusPage = new StatusPage(page);
    await page.route(STATUS_REQUEST, (route) => route.abort('connectionrefused'));
    await statusPage.open(runningSystem().statusPageUrl);
    await statusPage.expectState('serverDown');
    await statusPage.expectAdvice();
    await statusPage.markAsLoadedOnce();

    await page.unroute(STATUS_REQUEST);

    await statusPage.expectState('working');
    await statusPage.expectNotReloaded();
  });

  // This is how the development server of Vite answers when the API server behind it is dead.
  test('an empty answer 502 of a proxy also means that the server does not respond', async ({ page }) => {
    const statusPage = new StatusPage(page);
    await page.route(STATUS_REQUEST, (route) => route.fulfill({ status: 502, contentType: 'text/plain', body: '' }));

    await statusPage.open(runningSystem().statusPageUrl);

    await statusPage.expectState('serverDown');
  });
});

test.describe('S51: phone, contrast and themes', () => {
  test.use({
    viewport: { width: PHONE_WIDTH, height: 740 },
    isMobile: true,
    hasTouch: true,
    contextOptions: { reducedMotion: 'reduce' },
  });

  const answers: Record<PageState, (route: Route) => Promise<void>> = {
    working: (route) => route.continue(),
    databaseDown: (route) => route.fulfill({ status: 503, json: { error: 'database_unavailable' } }),
    serverDown: (route) => route.abort('connectionrefused'),
  };

  async function expectReadable(page: Page): Promise<void> {
    const width = await measureWidth(page);
    expect.soft(width.viewportWidth, 'the page must use the width of the phone').toBe(PHONE_WIDTH);
    expect.soft(width.contentWidth, 'no horizontal scroll').toBeLessThanOrEqual(PHONE_WIDTH);
    expect.soft(width.cutTexts, 'no text outside of the screen').toEqual([]);
    expect.soft(await findSmallButtons(page), 'buttons smaller than 44x44').toEqual([]);

    const contrasts = await measureTextContrast(page);
    expect.soft(contrasts.length, 'the page has text to measure').toBeGreaterThan(0);
    expect.soft(contrasts.filter(({ ratio }) => ratio < MIN_CONTRAST), 'text with low contrast').toEqual([]);
  }

  for (const colorScheme of COLOR_SCHEMES) {
    test.describe(`${colorScheme} theme`, () => {
      test.use({ colorScheme });

      for (const [state, answer] of Object.entries(answers)) {
        test(`the page is readable at ${PHONE_WIDTH} px: ${state}`, async ({ page }) => {
          await page.route(STATUS_REQUEST, answer);
          await openPage(page, runningSystem().statusPageUrl);
          await expect(page.getByRole('heading', { name: HEADINGS[state as PageState] })).toBeVisible();

          await expectReadable(page);
          await test.info().attach(`${state}, ${colorScheme}`, {
            body: await page.screenshot({ fullPage: true }),
            contentType: 'image/png',
          });
        });
      }

      test(`the page is readable at ${PHONE_WIDTH} px: loading`, async ({ page }) => {
        const held = await holdStatusRequests(page);
        await openPage(page, runningSystem().statusPageUrl);
        await held.firstRequest;
        await expect(page.locator('body')).toContainText(/[а-яё]{3,}/i);

        await expectReadable(page);
      });
    });
  }

  test('the page follows the theme of the device', async ({ page }) => {
    const statusPage = new StatusPage(page);
    await page.emulateMedia({ colorScheme: 'light' });
    await statusPage.open(runningSystem().statusPageUrl);
    await statusPage.expectState('working');
    const light = await measureBackgroundBrightness(page);

    await page.emulateMedia({ colorScheme: 'dark' });
    await statusPage.open(runningSystem().statusPageUrl);
    await statusPage.expectState('working');
    const dark = await measureBackgroundBrightness(page);

    expect(light).toBeGreaterThan(128);
    expect(dark).toBeLessThan(128);
  });
});

/** Keeps the page waiting for its first answer. */
async function holdStatusRequests(page: Page): Promise<{ firstRequest: Promise<void>; release: () => void }> {
  const { promise: released, resolve: release } = Promise.withResolvers<void>();
  const { promise: firstRequest, resolve: reportRequest } = Promise.withResolvers<void>();
  await page.route(STATUS_REQUEST, async (route) => {
    reportRequest();
    await released;
    await route.continue();
  });
  return { firstRequest, release };
}
