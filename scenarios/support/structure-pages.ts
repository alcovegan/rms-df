import { expect, type Locator } from '@playwright/test';

import { MorningPages } from './morning-pages.js';
import { openPage } from './open-page.js';
import { WHO } from './stock-pages.js';

/** Ticket 16: «Структура группы» and its forms. */
export const WAY_IN = /структура группы/i;
export const FIXED_HERE_NOT = /бренды и склады здесь не меняются/i;
export const RENAMED_EVERYWHERE = /новое название появится везде[^.]{0,20}в прошлых днях/i;
export const TILL_LATER = /касса не подключена[^.]{0,10}продажи появятся, когда е[её] подключат/i;
export const ENTER_OPENING = /(введите|ввести) начальный остаток/i;
export const COMMON = /общи[ей] склад/i;
export const FROM_WHOSE_NAME = /от чьего имени[^.]{0,40}(покупают|прода)/i;
export const TAKEN = /(уже есть|уже (записан|добавлен|существует)|занято|такое название)/i;
export const CHANGED = /измени|исправил/i;

export type FormKind = 'city' | 'brand' | 'legal-entity' | 'venue' | 'warehouse';
export const ADD_ACTIONS: Readonly<Record<FormKind, RegExp>> = {
  venue: /добавить заведение/i,
  warehouse: /добавить склад/i,
  city: /добавить город/i,
  brand: /добавить бренд/i,
  'legal-entity': /добавить юр/i,
};
const MAIN_BUTTON = /^(добавить|записать|сохранить|исправить|повтор)/i;

export class StructurePages extends MorningPages {
  get structureHeading(): Locator {
    return this.page.getByRole('heading', { name: WAY_IN, level: 1 });
  }

  async openStructure(): Promise<void> {
    await openPage(this.page, `${this.webUrl}structure`);
    await expect(this.structureHeading).toBeVisible();
  }

  async openForm(kind: FormKind, id?: string): Promise<void> {
    await openPage(this.page, `${this.webUrl}structure/${id === undefined ? `new/${kind}` : `${kind}/${id}`}`);
    await expect(this.nameField).toBeVisible();
  }

  /** The name of what the form is about. A venue has a second name, that of its warehouse. */
  get nameField(): Locator {
    return this.main.getByRole('textbox', { name: /^(?!.*склад).*назв|^(?!.*склад).*имя/i }).or(this.main.getByRole('textbox', { name: /назв/i })).first();
  }
  get address(): Locator {
    return this.main.getByRole('textbox', { name: /адрес/i });
  }
  get warehouseName(): Locator {
    return this.main.getByRole('textbox', { name: /склад/i });
  }
  brandBox(name: string): Locator {
    return this.main.getByRole('checkbox', { name });
  }
  override get mainButton(): Locator {
    return this.main.getByRole('button', { name: MAIN_BUTTON });
  }

  /** A link with this name, the first of them. */
  link(name: RegExp | string): Locator {
    return this.main.getByRole('link', { name }).first();
  }

  async who(name: string): Promise<void> {
    await this.choose(WHO, name);
  }

  /** A form that was loaded again may have forgotten who. */
  async whoAgain(name: string): Promise<void> {
    if (!(await this.chosen(WHO)).includes(name)) await this.who(name);
  }
}
