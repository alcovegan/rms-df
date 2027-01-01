import { expect, type Locator, type Page } from '@playwright/test';

import { AppPage } from './app-page.js';
import { query } from './database.js';
import { databaseContainer } from './docker.js';
import type { ExactStock } from './exact-stock.js';
import { openPage } from './open-page.js';
import { putSession, signedInAs, systemAt, tokenFor } from './sessions.js';

export const UNITS: Readonly<Record<string, string>> = { kg: 'кг', l: 'л', piece: 'шт' };

/** `5120.125` as «5 120,125». */
function withComma(number: string): string {
  const [whole = '', fraction] = number.split('.');
  const grouped = whole.replaceAll(/\B(?=(\d{3})+$)/g, ' ');
  return fraction === undefined ? grouped : `${grouped},${fraction}`;
}

/** The text as a value of its own: 4,5 кг is neither a part of 14,5 кг nor 5 кг a part of 1 005 кг. */
function whole(text: string): RegExp {
  const escaped = text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
  return new RegExp(String.raw`(?<![\d,.])(?<!\d )${escaped}(?![а-яё])`, 'i');
}

export function shownQuantity(quantity: string, unit = 'kg'): RegExp {
  return whole(`${withComma(quantity)} ${UNITS[unit]}`);
}

/** «353,10 ₽/кг»: an average price always has its kopecks. */
export function shownAverage(averagePrice: string, unit = 'kg'): RegExp {
  return whole(`${withComma(averagePrice)} ₽/${UNITS[unit]}`);
}

/** «5 120 ₽», with kopecks only if there are any. A price of a unit is something else. */
export function shownMoney(amount: string): RegExp {
  const kopecks = amount.includes('.') ? amount.replace(/^(\d+\.\d)$/, '$10') : amount;
  return new RegExp(`${whole(`${withComma(kopecks)} ₽`).source}(?!/)`, 'i');
}

/** «было 5 кг, стало 14,5 кг, средняя 353,10 ₽/кг», whatever stands between the numbers. */
export function shownChange(before: string, after: ExactStock, unit = 'kg'): RegExp {
  const parts = [
    `было[^\\d]{0,20}${withComma(before)} ${UNITS[unit]}`,
    `стало[^\\d]{0,20}${withComma(after.quantity)} ${UNITS[unit]}`,
    ...(after.averagePrice === null ? [] : [`${withComma(after.averagePrice)} ₽/${UNITS[unit]}`]),
  ];
  return new RegExp(parts.join('[^\\d]{0,40}'), 'i');
}

export type StockAddress = 'stock' | 'stock/receipt' | 'stock/opening' | 'journal';
/** Addresses of ticket 07. */
export type KitchenAddress = 'stock/cooking' | 'recipes' | 'recipes/new';
export const HEADINGS: Readonly<Record<StockAddress | KitchenAddress, string>> = {
  stock: 'Склад',
  'stock/receipt': 'Приёмка',
  'stock/opening': 'Начальный остаток',
  journal: 'Журнал',
  'stock/cooking': 'Приготовление',
  recipes: 'Рецептуры',
  'recipes/new': 'Новая рецептура',
};

const LISTS_OF_CHOICE = '[aria-haspopup="listbox"], [aria-haspopup="dialog"], [aria-haspopup="menu"], [aria-haspopup="true"]';
export const WHO = /кто|сотрудник|приним|считае|записыва/i;
export const WAREHOUSE = /склад/i;
/**
 * Fields that named the person before ticket 18. There are none any more: to choose somebody there means that they are
 * the one who is signed in.
 */
export const PERSON_FIELDS = new Set<RegExp>([WHO]);
export const ITEM = /товар/i;
const QUANTITY = /колич/i;
const PRICE = /цена/i;
const ADD_LINE = /добав|ещё/i;
const MAIN_BUTTON = /принять|запис|сохран|отправ|повтор|ввести|приготов|исправить/i;

/** Pages of ticket 05. Buttons and fields are found by their names, like a screen reader does it. */
export class StockPages extends AppPage {
  readonly main: Locator;
  readonly webUrl: string;

  constructor(page: Page, webUrl: string) {
    super(page, (request) => new URL(request.url()).pathname.startsWith('/api/'));
    this.webUrl = webUrl;
    this.main = page.getByRole('main');
  }

  heading(address: StockAddress | KitchenAddress): Locator {
    return this.page.getByRole('heading', { name: HEADINGS[address], level: 1 });
  }

  async open(address: StockAddress | KitchenAddress): Promise<void> {
    await openPage(this.page, `${this.webUrl}${address}`);
    await expect(this.heading(address)).toBeVisible();
  }

  /** Goes there like a person: by the navigation. */
  async goTo(address: 'stock' | 'journal' | 'recipes'): Promise<void> {
    await this.page.getByRole('link', { name: HEADINGS[address], exact: true }).click();
    await expect(this.heading(address)).toBeVisible();
  }

  /** A button or a link that looks like one. */
  action(name: RegExp): Locator {
    return this.main.getByRole('button', { name }).or(this.main.getByRole('link', { name }));
  }

  async startDocument(address: 'stock/receipt' | 'stock/opening'): Promise<void> {
    await this.action(address === 'stock/receipt' ? /принять товар/i : /начальный остаток/i)
      .first()
      .click();
    await expect(this.heading(address)).toBeVisible();
    await expect(this.page).toHaveURL(`${this.webUrl}${address}`);
  }

  /** After a success the page either shows an empty form at once or offers one more document. */
  async startNext(): Promise<void> {
    const next = this.action(/(принять|ввести|записать) ещё|нов(ая|ый|ую)|следующ/i);
    await expect(this.quantity().or(next).first()).toBeVisible();
    if (!(await this.quantity().isVisible())) await next.first().click();
    await expect(this.quantity()).toHaveValue('');
  }

  quantity(line = 0): Locator {
    return this.main.getByRole('textbox', { name: QUANTITY }).nth(line);
  }

  price(line = 0): Locator {
    return this.main.getByRole('textbox', { name: PRICE }).nth(line);
  }

  get linesCount(): Promise<number> {
    return this.main.getByRole('textbox', { name: QUANTITY }).count();
  }

  get mainButton(): Locator {
    return this.main.getByRole('button', { name: MAIN_BUTTON });
  }

  /** A list to choose from: a native one, a list box of ARIA or a group of radio buttons. */
  choice(name: RegExp, index = 0): Locator {
    const group = this.main.getByRole('group', { name }).filter({ has: this.page.getByRole('radio') });
    return this.main
      .getByRole('combobox', { name })
      .or(this.main.getByRole('radiogroup', { name }))
      .or(this.main.getByRole('button', { name }).and(this.page.locator(LISTS_OF_CHOICE)))
      .or(group)
      .nth(index);
  }

  /**
   * This person is signed in. A page that is open is loaded again, as after somebody else has signed in: call it before
   * anything is typed, because drafts belong to their person.
   */
  async signIn(name: string): Promise<void> {
    const system = systemAt(this.webUrl);
    if (!system) throw new Error(`No system of the scenarios serves ${this.webUrl}`);
    const userId = query(databaseContainer(system.project), `select id from rms.users where name = '${name}'`);
    if ((await signedInAs(this.page.context(), system)) === userId) return;
    const token = await tokenFor(system, userId);
    if (token === undefined) throw new Error(`There is no person "${name}" to be signed in`);
    await putSession(this.page.context(), this.webUrl, token);
    if (!this.page.url().startsWith(this.webUrl)) return;
    await openPage(this.page, this.page.url());
    await expect(this.main.getByRole('heading', { level: 1 }).first()).toBeVisible();
  }

  async choose(name: RegExp, option: string, index = 0): Promise<void> {
    if (PERSON_FIELDS.has(name)) return this.signIn(option);
    const field = this.choice(name, index);
    await expect(field).toBeVisible();
    if ((await field.evaluate((element) => element.tagName)) === 'SELECT') {
      const found = field.locator('option', { hasText: option });
      await expect(found).toHaveCount(1);
      await field.selectOption((await found.getAttribute('value')) ?? (await found.innerText()));
      return;
    }
    const radio = field.getByRole('radio', { name: option });
    if (await radio.isVisible()) return radio.check();
    await field.click();
    const choices = this.page.getByRole('option', { name: option }).or(this.page.getByRole('radio', { name: option }));
    await choices.click();
  }

  /** What is chosen now, as a person sees it. */
  chosen(name: RegExp, index = 0): Promise<string> {
    return this.choice(name, index).evaluate((element) => {
      if (element instanceof HTMLSelectElement) return element.selectedOptions[0]?.textContent ?? '';
      if (element instanceof HTMLInputElement) return element.value;
      const checked = element.querySelector('input:checked, [aria-checked="true"]');
      if (checked) return checked.closest('label')?.textContent ?? checked.getAttribute('aria-label') ?? '';
      return element.textContent ?? '';
    });
  }

  /** Whether a person can choose something else there. */
  isChoiceOpen(name: RegExp, index = 0): Promise<boolean> {
    return this.choice(name, index).evaluate((element) => {
      const isOff = (one: Element) => one.matches(':disabled, [aria-disabled="true"], [aria-readonly="true"]');
      const radios = [...element.querySelectorAll('input[type="radio"], [role="radio"]')];
      return !isOff(element) && (radios.length === 0 || radios.some((radio) => !isOff(radio)));
    });
  }

  /** Without the button there is no way to add a line either. */
  async canAddLine(): Promise<boolean> {
    const button = this.main.getByRole('button', { name: ADD_LINE });
    return (await button.count()) > 0 && (await button.first().isEnabled());
  }

  async addLine(): Promise<void> {
    const before = await this.linesCount;
    await this.main.getByRole('button', { name: ADD_LINE }).click();
    await expect(this.quantity(before)).toBeVisible();
  }

  async removeLine(index: number): Promise<void> {
    // Right after the page has been opened there are no lines to be counted yet.
    await expect(this.quantity(index)).toBeVisible();
    const before = await this.linesCount;
    await this.main.getByRole('button', { name: /удал|убра/i }).nth(index).click();
    await expect(this.quantity(before - 1)).toHaveCount(0);
  }

  async fillLine(line: { readonly item: string; readonly quantity: string; readonly price: string }, index = 0): Promise<void> {
    await this.choose(ITEM, line.item, index);
    await this.quantity(index).fill(line.quantity);
    await this.price(index).fill(line.price);
  }

  /** Visible texts right above, below or beside the field. What has been typed into fields is not among them. */
  textsNear(field: Locator): Promise<string[]> {
    return field.evaluate((element) => {
      const reach = 56;
      const box = element.getBoundingClientRect();
      const found: string[] = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node.textContent?.replaceAll(/\s+/g, ' ').trim() ?? '';
        if (text === '' || !node.parentElement?.checkVisibility({ visibilityProperty: true })) continue;
        range.selectNodeContents(node);
        const own = range.getBoundingClientRect();
        if (own.width <= 1 || own.height <= 1) continue;
        const isBeside = own.left < box.right && own.right > box.left;
        const isClose = own.bottom > box.top - reach && own.top < box.bottom + reach;
        if (isBeside && isClose) found.push(text);
      }
      return found;
    });
  }
}
