/** Ticket 17: the rows of the cities and of the brands, and the pages of one part. Found by what a person reads and by where a link leads. */
import { expect, type Locator } from '@playwright/test';

import { plainSpaces } from './app-page.js';
import { openPage } from './open-page.js';
import { ToDealWithPages } from './to-deal-with-pages.js';

export type Grouping = 'cities' | 'brands';

export const ALL_GROUP = /вся группа/i;
export const BY_CITY = 'По городам';
export const BY_BRAND = 'По брендам';
export const NO_CITY = /такого города нет/i;
export const NO_BRAND = /такого бренда нет/i;
export const WITHOUT_BRAND_NAME = /без бренда/i;
export const NO_TILL_AT_ALL = /касса не подключена/i;
export const NEVER_COUNTED_HERE = /инвентаризаций не было/i;
export const SALES_UNSEEN = /вчерашних продаж не видно/i;
export const PART_OF_SALES = /часть вчерашних продаж не привязана к заведению\. они показаны на общем экране\./i;
const OTHER_CARDS = '^(фудкост|выручка|разобрать сегодня|недостач)';

/** «4 заведения», «1 заведение» */
export function shownVenueCount(count: number): RegExp {
  const word = count % 10 === 1 && count % 100 !== 11 ? 'заведение' : count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14) ? 'заведения' : 'заведений';
  return new RegExp(`(?<!\\d)${count} ${word}(?![а-яё])`, 'i');
}

/** A sum of whole roubles, with its kopecks or without them. */
export function shownRoubles(roubles: number): RegExp {
  return new RegExp(`(?<![\\d,.])${String(roubles).replaceAll(/\B(?=(\d{3})+$)/g, ' ')}(,00)? ₽`);
}

/** «−300 ₽», as money that was saved stands in a row. */
export function shownSaved(roubles: number): RegExp {
  return new RegExp(`[-−–] ?${shownRoubles(roubles).source}`);
}

export class PartsPages extends ToDealWithPages {
  /** The address of a part, or of one of its lists. The plus of a set of brands may be written either way. */
  async openPart(grouping: Grouping, id: string, list?: 'shortages' | 'price-rises'): Promise<void> {
    await openPage(this.page, `${this.webUrl}${grouping}/${id}${list === undefined ? '' : `/${list}`}`);
    await expect(this.page.getByRole('heading', { level: 1 })).toBeVisible();
  }

  async expectAddress(path: string): Promise<void> {
    await expect(this.page).toHaveURL((url) => decodeURIComponent(url.pathname) === path);
  }

  /** Where all links of the content lead, in the order of the page. */
  async hrefs(): Promise<string[]> {
    const all = await this.main.getByRole('link').evaluateAll((links) => links.map((link) => link.getAttribute('href') ?? ''));
    return all.map((href) => decodeURIComponent(href));
  }

  /** The parts that have a row, in the order of the page. Their lists are not meant. */
  async partIds(grouping: Grouping): Promise<string[]> {
    const pattern = new RegExp(`^/${grouping}/([^/]+)$`);
    return (await this.hrefs()).flatMap((href) => pattern.exec(href)?.[1] ?? []);
  }

  /** The link to `path`, whatever way it is written. */
  async linkTo(path: string): Promise<Locator> {
    await expect.poll(() => this.hrefs(), `a link to ${path}`).toContain(path);
    return this.main.getByRole('link').nth((await this.hrefs()).indexOf(path));
  }

  switchButton(name: typeof BY_CITY | typeof BY_BRAND): Locator {
    return this.main.getByRole('button', { name, exact: true });
  }

  async expectChosenGrouping(grouping: Grouping): Promise<void> {
    await expect(this.switchButton(BY_CITY)).toHaveAttribute('aria-pressed', String(grouping === 'cities'));
    await expect(this.switchButton(BY_BRAND)).toHaveAttribute('aria-pressed', String(grouping === 'brands'));
  }

  async expectNoSwitch(): Promise<void> {
    for (const name of [BY_CITY, BY_BRAND] as const) await expect(this.switchButton(name)).toHaveCount(0);
  }

  /** The card «Заведения» of the morning. */
  async venuesText(): Promise<string> {
    return (await this.cardAround(this.part(/^заведения/i), OTHER_CARDS)).text;
  }

  /** The names in the order in which they stand in the card «Заведения». */
  async standingOrder(names: readonly string[]): Promise<string[]> {
    const text = await this.venuesText();
    return names.filter((name) => text.includes(plainSpaces(name))).toSorted((one, other) => text.indexOf(one) - text.indexOf(other));
  }
}
