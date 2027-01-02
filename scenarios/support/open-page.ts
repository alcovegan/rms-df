import { setTimeout as sleep } from 'node:timers/promises';

import { expect, type Page, type Request, test } from '@playwright/test';

import { ensurePerson } from './sessions.js';

/** Matches the request of the page wherever it goes: to the web address or straight to the server. */
export const STATUS_REQUEST = '**/api/system/status*';
const STATUS_PATH = '/api/system/status';

/** The page asks for the number of the version next to the status. */
export const VERSION_REQUEST = '**/api/system/version*';
const VERSION_PATH = '/api/system/version';

/** The question of the page `/shifts`. */
export const SHIFTS_REQUEST = '**/api/shifts*';
const SHIFTS_PATH = '/api/shifts';

const NETWORK_CHANGED = 'net::ERR_NETWORK_CHANGED';
const MAX_LOADS = 4;
/** One start of a container changes the network several times in a row. */
const PAUSE_BETWEEN_LOADS_MS = 500;

export function isStatusRequest(request: Request): boolean {
  return new URL(request.url()).pathname === STATUS_PATH;
}

export function isVersionRequest(request: Request): boolean {
  return new URL(request.url()).pathname === VERSION_PATH;
}

export function isShiftsRequest(request: Request): boolean {
  return new URL(request.url()).pathname === SHIFTS_PATH;
}

/**
 * On Linux Docker adds and removes network interfaces of the machine whenever a container starts or stops, for example
 * in the scenarios next door. Chromium then drops requests that are on their way, even those to 127.0.0.1.
 */
export function isCutByNetworkChange(request: Request): boolean {
  return request.failure()?.errorText === NETWORK_CHANGED;
}

/** Loads the address once. Returns the requests of the load that a network change has cut off. */
async function load(page: Page, url: string): Promise<string[]> {
  const cut: string[] = [];
  const remember = (request: Request) => {
    // A page repeats its question to the server by itself, a new load is not needed for it.
    const isQuestion = isStatusRequest(request) || isVersionRequest(request) || isShiftsRequest(request);
    if (isCutByNetworkChange(request) && !isQuestion) cut.push(request.url());
  };
  page.on('requestfailed', remember);
  try {
    await page.goto(url);
  } catch (error) {
    // Without the page itself there is nothing to load. Any other reason is a failure of the scenario.
    if (cut.length === 0) throw error;
  } finally {
    page.off('requestfailed', remember);
  }
  return cut;
}

/**
 * The only way for a scenario to open a page. A page that has lost one of its modules stays blank for ever, so the load
 * is repeated, but only if a request of this very load was cut off by a network change. A page that is blank for any
 * other reason stays blank, and the scenario fails.
 *
 * The browser has a session before the address is opened, see `ensurePerson`.
 */
export async function openPage(page: Page, url: string): Promise<void> {
  await ensurePerson(page.context(), url);
  for (let attempt = 1; ; attempt += 1) {
    const cut = await load(page, url);
    if (cut.length === 0) return;
    const description = `load ${attempt} of ${url}: ${cut.join(', ')}`;
    if (attempt === MAX_LOADS) throw new Error(`The network of this machine keeps changing, ${description}`);
    test.info().annotations.push({ type: 'network changed', description });
    await sleep(PAUSE_BETWEEN_LOADS_MS);
    // The same address with a `#` in it is no new load for a browser: the blank page would stay as it is.
    if (new URL(url).hash !== '') await page.goto('about:blank');
  }
}

const NO_RELOAD_MARK = 'scenarioPageWasNotReloaded';

/** Leaves a mark that disappears if the page is loaded again. */
export async function markAsLoadedOnce(page: Page): Promise<void> {
  await page.evaluate((mark) => Reflect.set(globalThis, mark, true), NO_RELOAD_MARK);
}

export async function expectNotReloaded(page: Page): Promise<void> {
  const isSamePage = await page.evaluate((mark) => Reflect.get(globalThis, mark) === true, NO_RELOAD_MARK);
  expect(isSamePage, 'the page must update itself without a reload').toBe(true);
}
