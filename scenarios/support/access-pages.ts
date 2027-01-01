import { expect, type Locator, type Page } from '@playwright/test';

import type { Person } from './access.js';
import { openPage } from './open-page.js';
import { leaveSignedOut } from './sessions.js';

export const SIGN_IN_HEADING = 'Вход';
export const WRONG = /неверный номер или пароль/i;
export const TOO_MANY = /слишком много попыток[.\s]*попробуйте через 1 минуту/i;
export const FORGOTTEN = /забыли пароль\? попросите новую ссылку у владельца/i;
export const SIGN_IN_AGAIN = /войдите ещё раз\. введённое сохранено/i;
export const LINK_OVER = /ссылка больше не работает/i;

export function headingOf(page: Page, name: string | RegExp): Locator {
  return page.getByRole('heading', { name, level: 1, exact: typeof name === 'string' });
}

export function phoneField(page: Page): Locator {
  return page.locator('input[type="tel"]');
}

export function currentPassword(page: Page): Locator {
  return page.locator('input[autocomplete="current-password"]');
}

export function newPassword(page: Page): Locator {
  return page.locator('input[autocomplete="new-password"]');
}

export function signInButton(page: Page): Locator {
  return page.getByRole('button', { name: 'Войти', exact: true });
}

/**
 * The text of the page and of its fields in one look. Asked one after the other, a field of the form may be gone before its
 * turn, and the question would wait for it.
 */
export function textWithFields(page: Page): Promise<string> {
  return page.evaluate(() => {
    const main = document.querySelector('main');
    return [main?.innerText ?? '', ...[...(main?.querySelectorAll('input') ?? [])].map(({ value }) => value)].join(' ');
  });
}

/** The round mark with the initials at the right end of the header. */
export function ownMark(page: Page): Locator {
  return page.locator('header a[href="/me"]');
}

/** «Утро» is open: its heading tells a day, and the navigation marks it. */
export async function expectMorning(page: Page): Promise<void> {
  await expect(headingOf(page, /вчера/i)).toBeVisible();
  await expect(page.getByRole('banner').getByRole('link', { name: 'Утро', exact: true })).toHaveAttribute('aria-current', /page|true/);
}

/** The browser gets nothing from the helpers: it is nobody until the scenario signs in on the page. */
export async function openSignedOut(page: Page, url: string): Promise<void> {
  leaveSignedOut(page.context());
  await openPage(page, url);
}

/** On «Вход», which must be shown already. */
export async function signInOnPage(page: Page, { phone, password }: Pick<Person, 'phone'> & { readonly password: string }): Promise<void> {
  await expect(headingOf(page, SIGN_IN_HEADING)).toBeVisible();
  await phoneField(page).fill(phone);
  await currentPassword(page).fill(password);
  await signInButton(page).click();
}

/** By the mark in the header and «Выйти», also past the warning about what is not sent. */
export async function signOutOnPage(page: Page): Promise<void> {
  await ownMark(page).click();
  await page.getByRole('button', { name: 'Выйти', exact: true }).click();
  const anyway = page.getByRole('button', { name: /всё равно выйти/i });
  await expect(anyway.or(headingOf(page, SIGN_IN_HEADING))).toBeVisible();
  if (await anyway.isVisible()) await anyway.click();
  await expect(headingOf(page, SIGN_IN_HEADING)).toBeVisible();
}
