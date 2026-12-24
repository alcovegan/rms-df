import { setTimeout as sleep } from 'node:timers/promises';

import { expect, type Locator, type Page, type Request } from '@playwright/test';

import { isCutByNetworkChange, isStatusRequest, openPage } from './open-page.js';
import { parseUtcTime } from './status-api.js';

export const HEADINGS = {
  working: 'Система работает',
  databaseDown: 'База данных недоступна',
  serverDown: 'Сервер не отвечает',
} as const;

export type PageState = keyof typeof HEADINGS;

/** The page has to notice any change within this time by itself. */
export const PAGE_UPDATE_TIMEOUT_MS = 10_000;

const RENDER_TIME_MS = 200;
const NO_RELOAD_MARK = 'scenarioPageWasNotReloaded';
/** An instruction, not only a statement: "запустите", "проверьте", "подождите" and the like. */
const ADVICE = /[а-яё]+(йте|ите|ьте)(сь)?(?![а-яё])/i;

/** The page of the ticket: one of its states and the time from the database. */
export class StatusPage {
  readonly page: Page;
  readonly time: Locator;
  /** Whether the last question of the page about the status was cut off by a network change. */
  #isLastAnswerLost = false;

  constructor(page: Page) {
    this.page = page;
    this.time = page.locator('time[datetime]');
    const remember = (request: Request) => {
      if (isStatusRequest(request)) this.#isLastAnswerLost = isCutByNetworkChange(request);
    };
    page.on('requestfailed', remember);
    page.on('requestfinished', remember);
  }

  open(url: string): Promise<void> {
    return openPage(this.page, url);
  }

  heading(state: PageState): Locator {
    return this.page.getByRole('heading', { name: HEADINGS[state] });
  }

  /** Waits for the state and checks that the page does not claim another one at the same time. */
  async expectState(state: PageState, timeoutMs = PAGE_UPDATE_TIMEOUT_MS): Promise<void> {
    if (state === 'serverDown') {
      const message = `the server is the reason for "${HEADINGS.serverDown}"`;
      await expect.poll(() => this.#isServerBlamed(), { message, timeout: timeoutMs }).toBe(true);
    } else {
      await expect(this.heading(state)).toBeVisible({ timeout: timeoutMs });
    }
    for (const [other, text] of Object.entries(HEADINGS)) {
      if (other !== state) await expect(this.page.getByText(text)).toHaveCount(0);
    }
  }

  /**
   * After a question that was cut off by a network change the page says the same, but the server has nothing to do with
   * it. So the next answer counts, and the page gets a moment to show it.
   */
  async #isServerBlamed(): Promise<boolean> {
    const isShown = async () => !this.#isLastAnswerLost && (await this.heading('serverDown').isVisible());
    if (!(await isShown())) return false;
    await sleep(RENDER_TIME_MS);
    return isShown();
  }

  async expectAdvice(): Promise<void> {
    await expect(this.page.locator('body')).toContainText(ADVICE);
  }

  async shownTime(): Promise<number> {
    return parseUtcTime(await this.time.getAttribute('datetime'));
  }

  async visibleLines(): Promise<string[]> {
    const text = await this.page.locator('body').innerText();
    return text
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '');
  }

  /** Leaves a mark that disappears if the page is loaded again. */
  async markAsLoadedOnce(): Promise<void> {
    await this.page.evaluate((mark) => Reflect.set(globalThis, mark, true), NO_RELOAD_MARK);
  }

  async expectNotReloaded(): Promise<void> {
    const isSamePage = await this.page.evaluate((mark) => Reflect.get(globalThis, mark) === true, NO_RELOAD_MARK);
    expect(isSamePage, 'the page must update itself without a reload').toBe(true);
  }
}
