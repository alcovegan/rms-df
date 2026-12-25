import { expect, type Locator } from '@playwright/test';

import type { Block } from './app-page.js';
import { KitchenPages } from './kitchen-pages.js';
import { openPage } from './open-page.js';

export const DISH_OR_PREPARATION = /блюдо или заготовка/i;
/** The costs are on their way: «Считаем себестоимость», «Рассчитывается». */
export const CALCULATING = /счита(ем|ет)|рассчит/i;
export const UNMATCHED = /не распознано/i;
export const PARTIAL = /неполный/i;
const PORTIONS = /сколько порций получается/i;

function grouped(whole: string): string {
  return whole.replaceAll(/\B(?=(\d{3})+$)/g, ' ');
}

/**
 * «4 500 ₽», with kopecks only if there are any. The number of a shift or a quantity may stand right before it: line
 * breaks cannot be seen in the text of a page.
 */
export function shownSum(amount: string): RegExp {
  const [whole = '', fraction] = amount.split('.');
  return new RegExp(`(?<![\\d,.])${grouped(whole)}${fraction === undefined ? '' : `,${fraction.padEnd(2, '0')}`} ₽(?!/)`);
}

/** «619,66 ₽»: the cost of a shift always has its kopecks. */
export function shownCost(kopecks: string): RegExp {
  const [whole = '', fraction = ''] = kopecks.split('.');
  return new RegExp(`(?<![\\d,.])${grouped(whole)},${fraction.padEnd(2, '0')} ₽(?!/)`);
}

/** Of a dish or an item. A whole sum may stand there with its kopecks or without them. */
export function shownOwnCost(kopecks: string): RegExp {
  const [whole = '', fraction = ''] = kopecks.split('.');
  const rest = Number(fraction) === 0 ? '(,00)?' : `,${fraction.padEnd(2, '0')}`;
  return new RegExp(`(?<![\\d,.])${grouped(whole)}${rest} ₽(?!/)`);
}

/** «13,8 %», always with one decimal place. */
export function shownFoodCost(percent: string): RegExp {
  return new RegExp(`(?<![\\d,.])${percent.replace('.', ',')} ?%`);
}

/**
 * A text that speaks about this shift and about no other one. Other scenarios have shifts with the same sums, and all of
 * them stand in one list.
 */
export function onlyShift(number: number): RegExp {
  return new RegExp(`^(?!.*смен[а-яё]* (?!${number}(?!\\d))\\d).*(?<![\\d.,:])${number}(?![.,:]?\\d)`, 'i');
}

/** A sign of any kind before the number: a hyphen, a minus. */
export function shownBelowZero(quantity: string, unit = 'кг'): RegExp {
  return new RegExp(`[-−–] ?${quantity.replace('.', ',')} ${unit}(?![а-яё])`, 'i');
}

/** Pages of ticket 08 on top of the earlier ones. */
export class SalesPages extends KitchenPages {
  async openShifts(): Promise<void> {
    await openPage(this.page, `${this.webUrl}shifts`);
    await expect(this.page.getByRole('heading', { name: 'Смены', level: 1, exact: true })).toBeVisible();
  }

  /** Also while nobody knows its number yet, or if there is no such shift. */
  async openShift(id: string): Promise<void> {
    await openPage(this.page, `${this.webUrl}shifts/${id}`);
    await expect(this.page.getByRole('heading', { level: 1 })).toHaveText(/смен/i);
  }

  shiftHeading(number: number): Locator {
    return this.page.getByRole('heading', { name: `Смена ${number}`, level: 1, exact: true });
  }

  /** On `/shifts`: the way to the shift itself. */
  shiftLink(id: string): Locator {
    return this.main.locator(`a[href$="/shifts/${id}"]`).first();
  }

  get portions(): Locator {
    return this.main.getByRole('textbox', { name: PORTIONS });
  }

  /** The smallest part of the page about one dish or item: it has all of the texts and none of the others. */
  async expectAlone(patterns: readonly RegExp[], strangers: readonly RegExp[]): Promise<Block> {
    const block = await this.waitForBlock(patterns);
    for (const stranger of strangers) expect(block.text, 'only this one').not.toMatch(stranger);
    return block;
  }
}
