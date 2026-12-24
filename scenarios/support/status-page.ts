import { expect, type Locator, type Page } from '@playwright/test';

import { parseUtcTime } from './status-api.js';

export const HEADINGS = {
  working: 'Система работает',
  databaseDown: 'База данных недоступна',
  serverDown: 'Сервер не отвечает',
} as const;

export type PageState = keyof typeof HEADINGS;

/** The page has to notice any change within this time by itself. */
export const PAGE_UPDATE_TIMEOUT_MS = 10_000;
/** Matches the request of the page wherever it goes: to the web address or straight to the server. */
export const STATUS_REQUEST = '**/api/system/status*';

const NO_RELOAD_MARK = 'scenarioPageWasNotReloaded';
/** An instruction, not only a statement: "запустите", "проверьте", "подождите" and the like. */
const ADVICE = /[а-яё]+(йте|ите|ьте)(сь)?(?![а-яё])/i;

/** The page of the ticket: one of its states and the time from the database. */
export class StatusPage {
  readonly page: Page;
  readonly time: Locator;

  constructor(page: Page) {
    this.page = page;
    this.time = page.locator('time[datetime]');
  }

  heading(state: PageState): Locator {
    return this.page.getByRole('heading', { name: HEADINGS[state] });
  }

  /** Waits for the state and checks that the page does not claim another one at the same time. */
  async expectState(state: PageState, timeoutMs = PAGE_UPDATE_TIMEOUT_MS): Promise<void> {
    await expect(this.heading(state)).toBeVisible({ timeout: timeoutMs });
    for (const [other, text] of Object.entries(HEADINGS)) {
      if (other !== state) await expect(this.page.getByText(text)).toHaveCount(0);
    }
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
