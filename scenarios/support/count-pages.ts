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
const RECORD = /^(запис|повтор|отправ|сохран)/i;
export const CLEAR = /очистить/i;

/** An empty field is not a zero. */
export const NOT_COUNTED = /не (считал|посчитал|посчитан)/i;
export const SHORTAGE = /недостач/i;
export const SURPLUS = /излиш/i;
export const AGREES = /сходится/i;
/** More was sold than recorded, so most likely a receipt is missing. */
export const BELOW_ZERO = /прода(ли|но) больше/i;
/** Something from before the count has come or was changed after it. */
export const CHANGED_SINCE = /(запис|измен|исправ|приш|появ)[а-яё]*[^.]{0,60}(позже|после|потом)|(позже|после|потом)[^.]{0,60}(запис|измен|исправ|приш|появ)/i;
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
