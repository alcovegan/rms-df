import { expect, type Locator, type Page } from '@playwright/test';

import { AppPage } from './app-page.js';
import { isShiftsRequest, openPage } from './open-page.js';

export { DATABASE_DOWN, SERVER_SILENT } from './app-page.js';

/** The page «Смены». */
export class ShiftsPage extends AppPage {
  readonly heading: Locator;

  constructor(page: Page) {
    super(page, isShiftsRequest);
    this.heading = page.getByRole('heading', { name: 'Смены', exact: true });
  }

  async open(webUrl: string): Promise<void> {
    await openPage(this.page, `${webUrl}shifts`);
    await expect(this.heading).toBeVisible();
  }
}

/** A number as a word of its own: 12, but neither 512 nor 12,5. */
export function wholeNumber(value: number): RegExp {
  return new RegExp(`(?<![\\d.,:])${value}(?![.,:]?\\d)`);
}

const MONTHS = ['янв', 'фев', 'мар', 'апр', 'ма[йя]', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

/** `2026-12-23` as «23 декабря», «23 дек.» or «23.12.2026». */
export function shownDay(day: string): RegExp {
  const [, month = '', date = ''] = day.split('-');
  return new RegExp(`(?<!\\d)0?${Number(date)}(\\.${month}(?!\\d)| ${MONTHS[Number(month) - 1]})`, 'i');
}
