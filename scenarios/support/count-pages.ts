import { expect, type Locator } from '@playwright/test';

import { named } from './kitchen-pages.js';
import { openPage } from './open-page.js';
import { PurchasePages } from './purchase-pages.js';
import type { Named } from './stock-api.js';
import { shownQuantity, WAREHOUSE, WHO } from './stock-pages.js';

export const COUNT_ADDRESS = 'stock/count';
export const COUNT_HEADING = /инвентаризац/i;
/** On «Склад»: the way to the count. */
export const START_COUNT = /посчитать товар/i;
/** The button of the bar: «Записать», and «Повторить отправку» while nobody knows what has become of the count. */
const RECORD = /^(?!.*первые)(запис|повтор|отправ|сохран)/i;
/** Beside it, if more is typed than goes at once. */
const RECORD_FIRST = /^записать первые 200$/i;
/** The way from a result to the form. */
const COUNT_AGAIN = /посчита|пересчита|подсч[её]т|считать/i;
export const CLEAR = /очистить/i;

/** An empty field is not a zero. */
export const NOT_COUNTED = /не (считал|посчитал|посчитан)/i;
export const SHORTAGE = /недостач/i;
export const SURPLUS = /излиш/i;
export const AGREES = /сходится/i;
/** By the records more has gone than there was. It need not have been sold: a cooking takes too. */
export const BELOW_ZERO = /(ушло|взяли|потратили|израсходова[а-яё]*)[^.]{0,20}больше|больше[^.]{0,30}чем (было|записан|приш)|не хватило/i;
export const SOLD_MORE = /прода(ли|но) больше/i;
export const RECEIPT = /при[её]мк/i;
export const COOKING = /приготовлени/i;
/** On the form: receipts and cookings are recorded before the count. */
export const RECORD_FIRST_OF_ALL = /(сначала|прежде|перед|до (подсчёта|начала))[^.]{0,60}(при[её]м[^.]{0,40}приготов|приготов[^.]{0,40}при[её]м)|(при[её]м[^.]{0,40}приготов|приготов[^.]{0,40}при[её]м)[^.]{0,60}(сначала|прежде|перед|до подсчёта)/i;
/** Something from before the count has come or was changed after it. */
export const CHANGED_SINCE = /(запис|измен|исправ|приш|появ)[а-яё]*[^.]{0,60}(позже|после|потом)|(позже|после|потом)[^.]{0,60}(запис|измен|исправ|приш|появ)/i;
/** For somebody who has typed 32 instead of 3.2: count this item again. Never a doubt about the figure itself. */
export const MISTYPED = /посчита[а-яё]*[^.]{0,60}(ещё раз|заново|снова)|(ещё раз|заново|снова)[^.]{0,30}посчита/i;
/** The difference of the next count is against the mistake, so nothing is really missing. */
export const NOT_REAL = /не(настоящ|верн)|не настоящ|не на самом деле|ошибочн/i;
/** More was typed than could be recorded at once. */
export const REST_WAITS = /(остальн|остал)[^.]{0,80}(жд[уё]т|не записан|на месте|в форме)|(жд[уё]т|не записан)[^.]{0,80}остальн/i;
/** Reasons that nobody knows, and a word that means something else in the glossary. */
export const GUESSED = /переплат|украл|краж|воров|порч|испорти|списан/i;
export const NOT_FOR_PEOPLE = /[a-z]+_[a-z]+|undefined|null|NaN|Invalid/;

/** «Посчитано 3 из 11» */
export function shownProgress(done: number, all: number): RegExp {
  return new RegExp(`посчитано[^\\d]{0,3}${done} из ${all}(?!\\d)`, 'i');
}

/** `282.48` as «282,48 ₽». A whole sum may stand there with its kopecks or without them. */
export function shownFound(kopecks: string): RegExp {
  const [whole = '', fraction = ''] = kopecks.split('.');
  const rest = Number(fraction) === 0 ? '(,00)?' : `,${fraction.padEnd(2, '0')}`;
  return new RegExp(`(?<![\\d,.])${whole.replaceAll(/\B(?=(\d{3})+$)/g, ' ')}${rest} ₽(?!/)`);
}

function difference(word: string, quantity: string, kopecks: string, unit: string): RegExp {
  return new RegExp(`${word}[^\\d]{0,15}${shownQuantity(quantity, unit).source} на[^\\d]{0,3}${shownFound(kopecks).source}`, 'i');
}
/** «Недостача 0,8 кг на 282,48 ₽» */
export function shownShortage(quantity: string, kopecks: string, unit = 'kg'): RegExp {
  return difference('недостача', quantity, kopecks, unit);
}
/** «Излишек 0,5 кг на 176,55 ₽» */
export function shownSurplus(quantity: string, kopecks: string, unit = 'kg'): RegExp {
  return difference('излишек', quantity, kopecks, unit);
}

/** Pages of ticket 09 on top of the earlier ones. */
export class CountPages extends PurchasePages {
  override get mainButton(): Locator {
    return this.main.getByRole('button', { name: RECORD });
  }

  get firstPartButton(): Locator {
    return this.main.getByRole('button', { name: RECORD_FIRST });
  }

  /** On a result: a link to the form, or a button that opens it if the result stands in its place. */
  get countAgain(): Locator {
    return this.main.locator(`a[href$="/${COUNT_ADDRESS}"], a[href*="/${COUNT_ADDRESS}?"]`).or(this.main.getByRole('button', { name: COUNT_AGAIN })).first();
  }

  /** The form is open, whatever its address says about the warehouse. */
  async expectForm(): Promise<void> {
    await expect(this.page).toHaveURL((url) => url.pathname === `/${COUNT_ADDRESS}`);
    await expect(this.countHeading).toBeVisible();
    await expect(this.choice(WAREHOUSE)).toBeVisible();
  }

  get countHeading(): Locator {
    return this.page.getByRole('heading', { name: COUNT_HEADING, level: 1 });
  }

  async openCount(): Promise<void> {
    await openPage(this.page, `${this.webUrl}${COUNT_ADDRESS}`);
    await expect(this.countHeading).toBeVisible();
  }

  async openResult(id: string): Promise<void> {
    await openPage(this.page, `${this.webUrl}${COUNT_ADDRESS}/${id}`);
    await expect(this.countHeading).toBeVisible();
  }

  /** From «Склад» like a person, without loading the page again. */
  async startCount(): Promise<void> {
    const way = this.action(START_COUNT).first();
    await expect(way).toBeVisible();
    await way.click();
    await expect(this.countHeading).toBeVisible();
    await expect(this.page).toHaveURL(`${this.webUrl}${COUNT_ADDRESS}`);
  }

  /** Who counts and where. Everything of the warehouse has to be there after that. */
  async begin(user: string, warehouse: Named, ...items: readonly Named[]): Promise<void> {
    await this.choose(WHO, user);
    await this.choose(WAREHOUSE, warehouse.name);
    for (const item of items) await expect(this.field(item)).toBeVisible();
  }

  /** The field for the quantity of an item: it is called like the item. */
  field(item: Pick<Named, 'name'>): Locator {
    return this.main.getByRole('textbox', { name: named(item) });
  }

  /** All of them, in the order of the page. */
  get fields(): Locator {
    return this.main.locator('input[inputmode="decimal"]');
  }

  /** What a person sees in every field, in the order of the page. */
  values(): Promise<string[]> {
    return this.fields.evaluateAll((fields) => fields.map((field) => (field instanceof HTMLInputElement ? field.value : '')));
  }
}
