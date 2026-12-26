import { expect, type Locator } from '@playwright/test';

import { KitchenPages, named } from './kitchen-pages.js';
import { openPage } from './open-page.js';
import type { Named } from './stock-api.js';
import { ITEM, shownQuantity, UNITS } from './stock-pages.js';

/** Fields of ticket 06 by the words of their labels. */
export const SUPPLIER = /поставщик/i;
/** On the page of a receipt: one of the orders that wait, or «Без заказа». */
export const ORDER = /заказ/i;
export const WITHOUT_ORDER = 'Без заказа';
const VALID_TO = /действует (до|по)|до какого|по какое|последний день/i;
const MAIN_BUTTON = /заказать|принять|запис|сохран|отправ|повтор|ввести|приготов|исправить/i;
const RECEIVE = /принять/i;

export type PurchaseAddress = 'purchases' | 'purchases/order' | 'purchases/price';
export const PURCHASE_HEADINGS: Readonly<Record<PurchaseAddress, string>> = {
  purchases: 'Закупки',
  'purchases/order': 'Новый заказ',
  'purchases/price': 'Договорная цена',
};

/** Parts of the page `/purchases`. */
export const WAITING = /ждём/i;
export const RECEIVED = /привезли/i;
export const OFF_AGREEMENT = /вне договор[её]нност/i;

export const AS_AGREED = /вс[её] как договаривались/i;
export const NOT_COME = /не привезли/i;
export const NOT_ORDERED = /не заказывали/i;
/** Words of the trade that nobody has to know, and one that already means something else in the glossary. */
export const FOREIGN_WORDS = /отклонени|переплат|расхождени|[a-z]+_[a-z]+|undefined|null|NaN|Invalid/i;

function grouped(number: string): string {
  const [whole = '', fraction] = number.split('.');
  const digits = whole.replaceAll(/\B(?=(\d{3})+$)/g, ' ');
  return fraction === undefined ? digits : `${digits},${fraction.padEnd(2, '0')}`;
}

/** «Привезли на 0,5 кг меньше», whatever stands first. */
export function shownLess(quantity: string, unit = 'kg'): RegExp {
  return nextTo(shownQuantity(quantity, unit), 'меньше');
}
export function shownMore(quantity: string, unit = 'kg'): RegExp {
  return nextTo(shownQuantity(quantity, unit), 'больше');
}
function nextTo({ source }: RegExp, word: string): RegExp {
  return new RegExp(`${source}[^\\d.;]{0,15}${word}|${word}[^\\d.;]{0,15}${source}`, 'i');
}

function perUnit(word: string, money: string, unit: string): RegExp {
  const name = unit === 'piece' ? 'шт(ук[аиу])?' : `${UNITS[unit]}`;
  return new RegExp(`${word}[^\\d]{0,10}(?<![\\d,.])${grouped(money)} ₽( за |/)${name}(?![а-яё])`, 'i');
}
/** «Дороже на 10 ₽ за кг», with kopecks only if there are any. */
export function shownDearer(money: string, unit = 'kg'): RegExp {
  return perUnit('дороже', money, unit);
}
export function shownCheaper(money: string, unit = 'kg'): RegExp {
  return perUnit('дешевле', money, unit);
}
/** «всего на 95 ₽» */
export function shownInTotal(money: string): RegExp {
  return new RegExp(`всего[^\\d]{0,12}(?<![\\d,.])${grouped(money)} ₽(?!/)`, 'i');
}
/** «Заказано 10 кг» */
export function shownOrdered(quantity: string, unit = 'kg'): RegExp {
  return new RegExp(`заказ[а-яё]*[^\\d]{0,10}${shownQuantity(quantity, unit).source}`, 'i');
}
/** «350 ₽/кг» or «350 ₽ за кг» */
export function shownPrice(money: string, unit = 'kg'): RegExp {
  return perUnit('', money, unit);
}

/** A calendar day `2026-12-05` as «5 декабря» or «05.12», wherever the browser is. */
export function shownDay(day: string): RegExp {
  const date = new Date(`${day}T00:00:00Z`);
  const words = date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  const [, month = '', number = ''] = day.split('-');
  return new RegExp(`(?<!\\d)(${words}|${number}\\.${month}(?!\\d))`, 'i');
}

/** Pages of ticket 06 on top of the earlier ones. */
export class PurchasePages extends KitchenPages {
  override get mainButton(): Locator {
    return this.main.getByRole('button', { name: MAIN_BUTTON });
  }

  get validTo(): Locator {
    return this.main.getByLabel(VALID_TO);
  }

  purchaseHeading(address: PurchaseAddress): Locator {
    return this.page.getByRole('heading', { name: PURCHASE_HEADINGS[address], level: 1, exact: true });
  }

  async openPurchases(address: PurchaseAddress = 'purchases'): Promise<void> {
    await openPage(this.page, `${this.webUrl}${address}`);
    await expect(this.purchaseHeading(address)).toBeVisible();
  }

  /** Goes there like a person: from the stock. */
  async goToPurchases(): Promise<void> {
    await this.goTo('stock');
    const way = this.action(/закупки/i).first();
    await expect(way).toBeVisible();
    await way.click();
    await expect(this.purchaseHeading('purchases')).toBeVisible();
    await expect(this.page).toHaveURL(`${this.webUrl}purchases`);
  }

  /** On `/purchases`: one of its two actions. */
  async start(address: 'purchases/order' | 'purchases/price'): Promise<void> {
    await this.action(address === 'purchases/order' ? /^заказать/i : /договорная цена/i).first().click();
    await expect(this.purchaseHeading(address)).toBeVisible();
    await expect(this.page).toHaveURL(`${this.webUrl}${address}`);
  }

  /** A line of a new order. The price follows from the item. */
  async fillOrderLine(item: Pick<Named, 'name'>, quantity: string, index = 0): Promise<void> {
    await this.choose(ITEM, item.name, index);
    await this.quantity(index).fill(quantity);
  }

  /** On `/purchases`: the way from the order of this supplier to its receipt. The supplier has only one order. */
  receiveButton(supplier: Named): Locator {
    const button = this.page.getByRole('button', { name: RECEIVE }).or(this.page.getByRole('link', { name: RECEIVE }));
    // Of the boxes around it the innermost one comes last.
    return this.main.locator('*').filter({ hasText: named(supplier) }).filter({ has: button }).last().locator(button);
  }

  /** The person has looked at another program and comes back: the page asks the server at once and not only after its pause. */
  async lookAgain(): Promise<void> {
    await this.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  }

  /** The receipt of this order by its address, like a new tab or a link from somewhere else. */
  async openReceiptOf(orderId: string): Promise<void> {
    await openPage(this.page, `${this.webUrl}stock/receipt?order=${orderId}`);
    await expect(this.heading('stock/receipt')).toBeVisible();
  }

  /** On the page of a receipt. */
  async chosenOrder(): Promise<string> {
    await expect(this.choice(ORDER)).toBeVisible();
    return this.chosen(ORDER);
  }

  async receiveOrder(supplier: Named): Promise<void> {
    await this.receiveButton(supplier).click();
    await expect(this.heading('stock/receipt')).toBeVisible();
    await expect.poll(() => this.chosenOrder(), 'the order is chosen').toMatch(named(supplier));
  }

  /** The heading of the part of `/purchases` in which the text stands. */
  partOf(words: RegExp): Promise<string | undefined> {
    return this.main.evaluate(
      (main, { source, flags }) => {
        const pattern = new RegExp(source, flags);
        const isAbout = (element: Element) => element instanceof HTMLElement && pattern.test(element.innerText.replaceAll(/\s+/g, ' '));
        let heading: string | undefined;
        for (const element of main.querySelectorAll<HTMLElement>('*')) {
          if (element.tagName === 'H2') heading = element.innerText.trim();
          // The innermost box that says it: the ones around it may begin before the heading.
          if (element.checkVisibility({ visibilityProperty: true }) && isAbout(element) && ![...element.children].some(isAbout)) return heading;
        }
        return undefined;
      },
      { source: words.source, flags: words.flags },
    );
  }

  async expectPart(words: RegExp, part: RegExp, timeoutMs?: number): Promise<void> {
    await expect.poll(() => this.partOf(words), { message: `${String(words)} stands under`, ...(timeoutMs === undefined ? {} : { timeout: timeoutMs }) }).toMatch(part);
  }
}
