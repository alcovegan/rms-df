import { setTimeout as sleep } from 'node:timers/promises';

import { expect, type Page, type Request } from '@playwright/test';

import { isCutByNetworkChange } from './open-page.js';
import { waitFor } from './waiting.js';

export const SERVER_SILENT = /сервер не отвечает/i;
export const DATABASE_DOWN = /база данных недоступна/i;
export const LOADING = /загруж|получа|ждём|провер/i;
const RENDER_TIME_MS = 200;
const DEFAULT_TIMEOUT_MS = 10_000;

/** Spaces between the digits of a sum are of several kinds, and none of them can be seen. */
export function plainSpaces(text: string): string {
  return text.replaceAll(/\s+/g, ' ').trim();
}

export interface Block {
  /** Everything that a person reads in it. */
  readonly text: string;
  readonly top: number;
  readonly bottom: number;
}

/** A page of RMS. It says nothing about the markup: everything is found by what is written on the page. */
export class AppPage {
  readonly page: Page;
  #isLastAnswerLost = false;

  constructor(page: Page, isQuestion: (request: Request) => boolean) {
    this.page = page;
    const remember = (request: Request) => {
      if (isQuestion(request)) this.#isLastAnswerLost = isCutByNetworkChange(request);
    };
    page.on('requestfailed', remember);
    page.on('requestfinished', remember);
  }

  async text(): Promise<string> {
    return plainSpaces(await this.page.locator('body').innerText());
  }

  /** Waits for the text. A question that a network change has cut off says nothing about the server. */
  async expectText(pattern: RegExp, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<void> {
    const isShown = async () => !this.#isLastAnswerLost && pattern.test(await this.text());
    await expect
      .poll(
        async () => {
          if (!(await isShown())) return `no ${String(pattern)} in: ${await this.text()}`;
          await sleep(RENDER_TIME_MS);
          return (await isShown()) ? 'shown' : 'shown for a moment';
        },
        { timeout: timeoutMs },
      )
      .toBe('shown');
  }

  async expectNoText(pattern: RegExp): Promise<void> {
    expect(await this.text()).not.toMatch(pattern);
  }

  /** The smallest part of the page that has all the texts: a row, a card, whatever the author has chosen. */
  async findBlock(...patterns: readonly RegExp[]): Promise<Block | undefined> {
    const blocks = await this.page.evaluate(() =>
      [...document.querySelectorAll('body *')]
        // Icons are SVG elements, and those have no text of their own.
        .filter((element) => element instanceof HTMLElement)
        .filter((element) => element.checkVisibility({ visibilityProperty: true }))
        .map((element) => {
          const { top, bottom } = element.getBoundingClientRect();
          return { text: element.innerText, top, bottom };
        }),
    );
    return blocks
      .map((block) => ({ ...block, text: plainSpaces(block.text) }))
      .filter(({ text }) => patterns.every((pattern) => pattern.test(text)))
      .toSorted((one, other) => one.text.length - other.text.length)[0];
  }

  waitForBlock(patterns: readonly RegExp[], timeoutMs = DEFAULT_TIMEOUT_MS): Promise<Block> {
    return waitFor(`the page shows ${patterns.map(String).join(' and ')} together`, timeoutMs, () =>
      this.findBlock(...patterns),
    ).catch(async (error: unknown) => {
      throw new Error(`${String(error)}. The page: ${await this.text()}`, { cause: error });
    });
  }
}
