import { expect, type Locator, type Page } from '@playwright/test';

import { openPage } from './open-page.js';
import type { Member } from './roles.js';
import { putSession } from './sessions.js';

/** Words of the contract on the pages of ticket 19. */
export const CLOSED = 'Раздел вам не открыт';
export const ASK_OWNER = /если он нужен для работы, попросите владельца/i;
export const NO_ROLE_YET = /роли пока нет/i;
export const NO_ROLE_ADVICE = /попросите владельца выдать её\. без роли остальные страницы не открываются/i;
export const CHECK_AGAIN = 'Проверить ещё раз';
export const NOT_ACCEPTED = /запись не принята/i;
export const CLOSED_TO_YOU = /эта часть rms вам больше не открыта\. введ[её]нное осталось здесь, покажите его владельцу/i;
export const NOT_KNOWN_EARLIER = /неизвестно, записалась ли она раньше/i;
const SETTLE_MS = 500;

export function heading(page: Page, name?: string | RegExp): Locator {
  return page.getByRole('heading', { level: 1, ...(name === undefined ? {} : { name, exact: typeof name === 'string' }) });
}

/** The browser is this person, who has come by an invitation. */
export async function openAs(page: Page, { token }: Pick<Member, 'token'>, webUrl: string, address = ''): Promise<void> {
  await putSession(page.context(), webUrl, token);
  await openPage(page, `${webUrl}${address}`);
}

/** Every question to the server about the data of the group, and what it was answered with. */
export function watchData(page: Page): { readonly asked: string[]; readonly refused: string[] } {
  const asked: string[] = [];
  const refused: string[] = [];
  page.on('response', (response) => {
    const { pathname } = new URL(response.url());
    if (!pathname.startsWith('/api/') || /^\/api\/(session|system|clock)/.test(pathname)) return;
    asked.push(pathname);
    if (response.status() >= 400) refused.push(`${response.status()} ${pathname}`);
  });
  return { asked, refused };
}

/** The page has its heading and has stopped saying that it is still getting something. */
export async function expectSettled(page: Page): Promise<void> {
  await expect(heading(page).first()).toBeVisible();
  await expect(page.getByText(/загружаем|получаем|загрузка/i)).toHaveCount(0);
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {
    // A page that goes on asking is never idle: what it shows is judged as it is.
  });
  await page.waitForTimeout(SETTLE_MS);
}
