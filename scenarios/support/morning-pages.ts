import { setTimeout as sleep } from 'node:timers/promises';

import { expect, type Locator } from '@playwright/test';

import { plainSpaces } from './app-page.js';
import { CountPages } from './count-pages.js';
import { fraction, kopecks } from './exact-morning.js';
import { openPage } from './open-page.js';

const WEEKDAYS = ['воскресень', 'понедельник', 'вторник', 'сред[аыуе]', 'четверг', 'пятниц', 'суббот'];

export const OVERSPENT = /вчера переплатили за продукты/i;
export const SAVED = /вчера уложились в план/i;
/** Which venue has overspent most. Only where there are several of them. */
export const MOST = /больше (всех|всего|половины)|сильнее всего|самая большая/i;
export const LOOK = /посмотреть/i;
export const DEARER = /подорожал/i;
export const SET_TARGET = /задайте план фудкоста|задать план/i;
export const CHANGE_TARGET = /изменить план/i;
export const NO_SHIFTS = /смен[а-яё]* (вчера )?не было|не было (ни одной )?смен|нет смен|ни одной смены|не работал/i;
export const NO_TILL = /нет кассы|без кассы|касса не (подключена|указана|задана)|не подключена касса|касс[а-яё]*[^.]{0,20} нет(?![а-яё])/i;
export const STILL_OPEN = /смена (ещё )?(открыта|не закрыта)|ещё (открыта|не закрыта)|не закрыл/i;
/** The sum may still grow: the till has not told everything. */
export const REVENUE_INCOMPLETE = /(выручк|сумм|продаж|данны)[^.]{0,60}(неполн|не вс[её]|част)|(неполн|не вс[её])[^.]{0,60}(выручк|сумм|продаж|данны)/i;
/** Of a day in a chart: some of its dishes have no cost. */
export const DAY_INCOMPLETE = /неполн|не (у )?всех|не вс[её]/i;
/** The overspend is that of the dishes whose cost is known. */
export const ONLY_KNOWN = /(только|лишь)[^.]{0,80}(известн|посчитан|себестоимост)|(без|не (входят|учитыва))[^.]{0,80}(себестоимост|рецептур|посчитан)/i;
/** What these pages say nothing about, because nobody knows it. */
export const NOT_KNOWN_HERE = /прибыл|аренд|зарплат|комисси/i;
/**
 * Reasons that RMS has not calculated. What a count has found may stand on the page one day, but never as the reason of an
 * overspend.
 */
export const GUESSED = /(из-за|потому что|причин[а-яё]*)[^.]{0,60}(недостач|списан|порч|повар)|украл|краж|воров|причина неизвестна|неизвестная причина/i;
export const NOT_FOR_PEOPLE = /[a-z]+_[a-z]+|undefined|null|NaN|Invalid|\[object/;
/** Of money or of a food cost. What is not known is told in words. */
export const ZERO = /(?<![\d,])0(,0+)? ?(₽|%|п\. ?п)/;
/** Sales that no venue has made: RMS does not know the till or whose warehouse it is. */
export const OF_NOBODY = /не (относ|привязан|принадлеж|закрепл|входят)|ни к одному|ни одному|неизвестно, (где|какого|какому)|не знает, (где|какого|какому|чь)/i;
export const TELL_SOMEBODY = /сообщите|передайте|скажите|обратитесь|попросите/i;
const EARLIER_DAYS = /ранн|прежни[ех] д|прошл[а-яё]+ д|вс[её]х? (прошл|предыдущ)|предыдущ|дни до|до (него|этого|вчера)/i;
const DAYS_FOLLOW = /(тоже|также|и (более )?ранн|и (вс|предыдущ|прошл)|по нему|этому плану|новому плану|новым планом|с ним|в том числе|(?<!не )изменятся)(?![а-яё])/i;
const DAYS_KEEP = /(остан|сохран|не (из)?мен|прежн[а-яё]+ план|свой план|свои план)/i;
const TARGET = /план фудкоста/i;

/** «13 %», with or without a zero after the comma. */
export function shownPercent(percent: string): RegExp {
  const [whole = '', rest = '0'] = percent.split('.');
  return new RegExp(`(?<![\\d,])${whole}${rest === '0' ? '(,0)?' : `,${rest}`} ?%`);
}

/** «План 13 %», also «план: 13 %» */
export function shownTarget(percent: string): RegExp {
  return new RegExp(`план[^\\d]{0,12}${shownPercent(percent).source}`, 'i');
}

/** «+0,8 п. п.», with a sign of any kind. */
export function shownDeviation(deviation: string): RegExp {
  const isBelow = deviation.startsWith('-');
  const [whole = '', rest = '0'] = deviation.replace('-', '').split('.');
  return new RegExp(`${isBelow ? '[-−–]' : '\\+'} ?${whole},${rest} ?п\\. ?п`, 'i');
}

function grouped(whole: string): string {
  return whole.replaceAll(/\B(?=(\d{3})+$)/g, ' ');
}

/** «34,66 ₽» of `34.6551724138`: always with its kopecks, whatever sign or word stands before it. */
export function shownKopecks(amount: string): RegExp {
  const [whole = '', rest = ''] = kopecks(fraction(amount.replace('-', ''))).split('.');
  return new RegExp(`(?<![\\d,.])${grouped(whole)},${rest} ₽(?!/)`);
}

/** «Прошлая среда», «в среду», whatever the case. */
export function shownWeekday(day: string): RegExp {
  return new RegExp(WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()] ?? '', 'i');
}

/** «Больше на 25 %», «+25 %» */
export function shownChange(percent: string): RegExp {
  const isLess = percent.startsWith('-');
  return new RegExp(`(${isLess ? '[-−–]|меньше на|ниже на' : '\\+|больше на|выше на'}) ?${percent.replace('-', '').replace('.', ',')}(,0)? ?%`, 'i');
}

/** «619,66 ₽ − 13 % от 4 500 ₽ = 34,66 ₽» */
export function shownFormula(cost: string, target: string, revenue: string, overspend: string): RegExp {
  const sign = Number(overspend) < 0 ? '[-−–] ?' : '';
  const [whole = '', rest] = revenue.split('.');
  const planned = `${grouped(whole)}${rest === undefined ? '(,00)?' : `,${rest.padEnd(2, '0')}`} ₽`;
  return new RegExp(`${shownKopecks(cost).source} ?[-−–] ?${shownPercent(target).source} (от|×|x|\\*|·) ?${planned} ?= ?${sign}${shownKopecks(overspend).source}`, 'i');
}

/** A chart of 28 days, found by what it tells a screen reader. */
export type ChartName = 'overspend' | 'foodCost' | 'revenue';
const CHARTS: Readonly<Record<ChartName, RegExp>> = { overspend: /переплат/i, foodCost: /фудкост/i, revenue: /выручк/i };
const CHART_ROLES = ['img', 'figure', 'group', 'slider', 'application', 'listbox'] as const;
const LEAST_CHART_WIDTH = 200;
const REVEAL_TIMEOUT_MS = 20_000;
const OPENING_TIME_MS = 300;

/** Pages of ticket 10 on top of the earlier ones. */
export class MorningPages extends CountPages {
  /** Like a person in the morning: the bare address of RMS. */
  async openMorning(): Promise<void> {
    await openPage(this.page, this.webUrl);
    await expect(this.page).toHaveURL(this.webUrl);
    await expect(this.page.getByRole('heading', { level: 1 })).toBeVisible();
  }

  async openVenueDay(venueId: string, day: string): Promise<void> {
    await openPage(this.page, `${this.webUrl}venues/${venueId}/${day}`);
    await expect(this.page.getByRole('heading', { level: 1 })).toBeVisible();
  }

  async openPlan(venueId: string): Promise<void> {
    await openPage(this.page, `${this.webUrl}venues/${venueId}/plan`);
    await expect(this.page.getByRole('heading', { level: 1 })).toHaveText(/план/i);
  }

  /** Spaces that keep a day together look like others, so the heading is read like the rest of the page. */
  async expectHeading(...patterns: readonly RegExp[]): Promise<void> {
    const heading = this.page.getByRole('heading', { level: 1 });
    for (const pattern of patterns) await expect.poll(async () => plainSpaces(await heading.innerText())).toMatch(pattern);
  }

  /**
   * On the page of the plan: whether the days before yesterday are measured by the new plan too, or keep theirs. Only the
   * sentences about earlier days are read.
   */
  async expectEarlierDays(what: 'follow' | 'stay'): Promise<void> {
    const about = async () => (await this.text()).split(/[.!?] /).filter((sentence) => EARLIER_DAYS.test(sentence)).join('. ');
    await expect.poll(about, `the earlier days ${what}`).toMatch(what === 'stay' ? DAYS_KEEP : DAYS_FOLLOW);
    expect(await about(), 'and the page does not say the opposite').not.toMatch(what === 'stay' ? DAYS_FOLLOW : DAYS_KEEP);
  }

  /**
   * What the bright card says: everything that stands above «Фудкост», without the heading of the page. What the rows of the
   * venues say below is something else.
   */
  async brightText(): Promise<string> {
    const { y } = (await this.part(/^фудкост$/i).boundingBox()) ?? { y: 0 };
    const texts = await this.main.evaluate((main, below) => {
      const found: string[] = [];
      const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const element = node.parentElement;
        if (!element?.checkVisibility({ visibilityProperty: true }) || element.closest('h1')) continue;
        if (element.getBoundingClientRect().bottom + window.scrollY <= below) found.push(node.textContent ?? '');
      }
      return found.join(' ');
    }, y + (await this.page.evaluate(() => window.scrollY)));
    return plainSpaces(texts);
  }

  /** The heading of a card or of a part of the page. */
  part(name: RegExp): Locator {
    return this.main.getByRole('heading', { name }).first();
  }

  venueLink(venueId: string, day: string): Locator {
    return this.main.locator(`a[href$="/venues/${venueId}/${day}"]`);
  }

  /** The way to the shift itself, also from a page that is not «Смены». */
  shiftLink(id: string): Locator {
    return this.main.locator(`a[href$="/shifts/${id}"]`).first();
  }

  shiftHeading(number: number): Locator {
    return this.page.getByRole('heading', { name: `Смена ${number}`, level: 1, exact: true });
  }

  get target(): Locator {
    return this.main.getByRole('textbox', { name: TARGET });
  }

  /** The chart that tells about this. */
  chart(name: ChartName): Locator {
    const [first = this.main, ...others] = CHART_ROLES.map((role) => this.main.getByRole(role, { name: CHARTS[name] }));
    return others.reduce((all, one) => all.or(one), first).filter({ has: this.page.locator('svg, rect, path, line, polyline') }).first();
  }

  /** What the chart is called and how it is described, as a screen reader says it. */
  async spoken(name: ChartName): Promise<string> {
    const chart = this.chart(name);
    await expect(chart, `the chart of the ${name}`).toBeVisible();
    return plainSpaces(
      await chart.evaluate((element) => {
        const textOf = (ids: string | null) => (ids ?? '').split(/\s+/).map((one) => (one === '' ? '' : (document.getElementById(one)?.textContent ?? ''))).join(' ');
        const own = [element.getAttribute('aria-label'), textOf(element.getAttribute('aria-labelledby')), textOf(element.getAttribute('aria-describedby')), element.getAttribute('aria-valuetext')];
        const inside = [...element.querySelectorAll('title, desc, figcaption')].map((one) => one.textContent);
        return [...own, ...inside].filter(Boolean).join(' ');
      }),
    );
  }

  async chartBox(name: ChartName): Promise<{ readonly x: number; readonly y: number; readonly width: number; readonly height: number }> {
    const chart = this.chart(name);
    await chart.scrollIntoViewIfNeeded();
    const box = await chart.boundingBox();
    if (!box) throw new Error(`The chart of the ${name} is on the page`);
    expect(box.width, 'large enough to be read').toBeGreaterThan(LEAST_CHART_WIDTH);
    return box;
  }

  /** Everything that can be read on the page, the texts of charts included. */
  async everything(): Promise<string> {
    const texts = await this.page.evaluate(() => [...document.querySelectorAll('svg text')].map((one) => one.textContent ?? '').join(' '));
    return plainSpaces(`${await this.text()} ${texts}`);
  }

  async expectEverywhere(patterns: readonly RegExp[], message: string): Promise<void> {
    const missing = async (): Promise<string[]> => {
      const text = await this.everything();
      return patterns.filter((pattern) => !pattern.test(text)).map(String);
    };
    await expect.poll(missing, { message }).toEqual([]);
  }

  /**
   * Opens one thing after the other until the page shows what is wanted. A button that has been pressed is not among the
   * closed ones any more, so they are looked for anew every time. At first there may be none: the page is still loading.
   */
  override async reveal(wanted: RegExp): Promise<void> {
    const closed = this.main.locator('details:not([open]) > summary, button[aria-expanded="false"]').first();
    const deadline = Date.now() + REVEAL_TIMEOUT_MS;
    while (Date.now() < deadline && !wanted.test(await this.text())) {
      if (await closed.isVisible()) await closed.click();
      // What was opened may have to ask the server first.
      await sleep(OPENING_TIME_MS);
    }
    await this.expectText(wanted);
  }

  /** Puts the keyboard on the chart, or on the part of it that takes the keys. */
  async focusChart(name: ChartName): Promise<void> {
    const isFocused = await this.chart(name).evaluate((element) => {
      const canTakeKeys = '[tabindex="0"], button, input, a[href]';
      const target = element.matches(canTakeKeys) ? element : (element.querySelector(canTakeKeys) ?? element.closest('[tabindex="0"]'));
      if (!(target instanceof HTMLElement || target instanceof SVGElement)) return false;
      target.focus();
      return document.activeElement === target;
    });
    expect(isFocused, `the chart of the ${name} can be reached with the keyboard`).toBe(true);
  }
}
