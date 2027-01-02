import { expect, type Locator, type Page } from '@playwright/test';

import { type Level, levelInTable, type RoleBody, type RoleName, type Section } from './roles.js';
import { CLOSED, expectSettled, heading, openAs, watchData } from './roles-pages.js';
import { reaches } from './several-roles.js';

/** Words of the contract on the pages of ticket 20. */
export const ADD_ROLE = 'Добавить роль';
export const REMOVE_ROLE = 'Убрать роль';
export const WITHOUT_ROLE = /без роли\. увидит только свою страницу/i;
export const CHOOSE_ROLE = 'Выберите роль';
export const CHOOSE_PLACE = 'Выберите хотя бы одно место';
export const COMMON_THING = 'Это общее для всей группы';
const BLOCK = 'data-scenario-block';
const MOST_OF_ONE_SHAPE = 6;

function isReached(roles: readonly RoleName[], section: Section, needed: Level = 'sees'): boolean {
  return roles.some((role) => reaches(levelInTable(role, section), needed));
}

/** The items of the navigation in their order, by the table of the spec. */
export function expectedNavigation(roles: readonly RoleName[]): string[] {
  const has = (section: Section) => isReached(roles, section);
  const purchases = has('purchase_orders') || has('goods_receipts') || has('suppliers');
  return [
    ...(has('cost') ? ['Утро'] : []),
    ...(has('stock') ? ['Склад'] : purchases ? ['Закупки'] : []),
    ...(has('menu') || has('recipes') ? ['Рецептуры'] : []),
    ...(has('stock') ? ['Журнал'] : []),
    ...(has('sales_and_shifts') ? ['Смены'] : []),
    ...(roles.includes('owner') ? ['Состояние системы'] : []),
  ];
}

export function navigationLinks(page: Page): Locator {
  return page.getByRole('banner').getByRole('navigation').getByRole('link');
}

export async function navigationNames(page: Page): Promise<string[]> {
  return (await navigationLinks(page).allTextContents()).map((name) => name.trim());
}

/** What a page may not advise to somebody with these roles: to do what is closed to them. */
export function forbiddenAdvice(roles: readonly RoleBody[]): readonly RegExp[] {
  const may = (section: Section, needed: Level, isCommon = false) =>
    roles.some((role) => (!isCommon || role.wholeGroup) && reaches(levelInTable(role.role as RoleName, section), needed));
  return [
    ...(may('recipes', 'decides', true) ? [] : [/запишите (рецептуру|её с датой)|сначала запишите её/i]),
    ...(may('stock', 'decides') ? [] : [/введите (его |их |этот )?начальный остаток|введите его\. у следующих|посчитайте(,| товар| его| этот| сколько| что)/i]),
    ...(may('suppliers', 'decides', true) ? [] : [/запишите( новую цену|, о какой цене|, почём| почём)|начните с договорной цены/i]),
    ...(may('goods_receipts', 'decides') ? [] : [/запишите приёмку|сначала запишите приёмку|примите первый товар|запишите их, а в приёмке/i]),
    ...(may('sales_and_shifts', 'sees') ? [] : [/откройте «смены»/i]),
    ...(roles.some(({ role }) => role === 'owner') ? [] : [/задайте (план|его)/i]),
  ];
}

/**
 * What is left behind where something was hidden: a painted box with nothing in it, a heading over nothing, a bullet or a
 * separator at the edge of a line.
 */
export function findLeftovers(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const main = document.querySelector('main');
    if (!main) return ['the page has no content'];
    const found: string[] = [];
    const isVisible = (element: Element) => element.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    const content = 'svg, img, input, select, textarea, button, a, progress, canvas, [role="progressbar"]';
    for (const element of main.querySelectorAll('*')) {
      if (!isVisible(element) || element.matches(content) || element.closest('svg')) continue;
      const { backgroundColor, borderTopWidth, boxShadow } = getComputedStyle(element);
      const isPainted = !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(backgroundColor) || boxShadow !== 'none' || Number.parseFloat(borderTopWidth) > 0;
      const { height, width } = element.getBoundingClientRect();
      const isEmpty = (element as HTMLElement).innerText.trim() === '' && !element.querySelector(content);
      if (isEmpty && isPainted && height >= 48 && width >= 48) found.push(`an empty frame of ${Math.round(width)} by ${Math.round(height)}: ${element.className}`);
    }
    const headings = [...main.querySelectorAll('h2, h3')].filter(isVisible);
    const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    const texts: Node[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.textContent?.trim() && node.parentElement && isVisible(node.parentElement)) texts.push(node);
    }
    for (const heading of headings) {
      const next = texts.find((node) => !heading.contains(node) && Boolean(heading.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING));
      const over = next?.parentElement?.closest('h1, h2, h3');
      if (!next || (over && over.tagName <= heading.tagName)) found.push(`a heading over nothing: ${heading.textContent}`);
    }
    for (const line of main.innerText.split('\n')) {
      if (/^\s*[·•|]|[·•|]\s*$/.test(line)) found.push(`a separator at the edge: ${line}`);
    }
    return found;
  });
}

/** Links and buttons that look as if they were there and do nothing. */
export function findDisabled(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('header a, header button, main a, main button')]
      .filter((element) => element.checkVisibility({ visibilityProperty: true }) && element.matches(':disabled, [aria-disabled="true"]'))
      .map((element) => element.textContent?.trim() ?? ''),
  );
}

/** Addresses of one kind differ only by the ids and days in them. */
function shapeOf(address: string): string {
  return address.replaceAll(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, ':id').replaceAll(/\d{4}-\d{2}-\d{2}/g, ':day').replaceAll(/=[^&]*/g, '=');
}

/** Opens everything that hides its content behind a press, so that the links in it are found. Nothing is recorded by it. */
async function unfold(page: Page): Promise<void> {
  const closed = page.getByRole('main').locator('button[aria-expanded="false"]:not([aria-haspopup]), details:not([open]) > summary');
  const count = Math.min(await closed.count(), 3);
  // Every press takes one out of the list, so the first one is always the next one.
  for (let index = 0; index < count; index += 1) await closed.first().click();
  if (count > 0) await expectSettled(page);
}

async function linksOf(page: Page, webUrl: string): Promise<string[]> {
  const all = await page.locator('header a[href]:visible, main a[href]:visible').evaluateAll((links) => links.map((link) => (link as HTMLAnchorElement).href));
  const { origin } = new URL(webUrl);
  return all.map((href) => new URL(href)).filter((url) => url.origin === origin).map((url) => `${url.pathname}${url.search}`);
}

export interface Walk {
  readonly visited: readonly string[];
  /** The text of the content of every page that was opened, by its address. */
  readonly texts: ReadonlyMap<string, string>;
}

interface WalkOptions {
  readonly roles: readonly RoleBody[];
  /** A session of an owner: a button that is disabled for them too is not disabled because of a role. */
  readonly ownerToken: string;
  /** Beside `/` and «Вы». */
  readonly also?: readonly string[];
}

/**
 * Goes from `/` everywhere that the links of the pages lead, as this person, and requires of every page: it is open, it
 * has asked for nothing that was refused, nothing on it is disabled because of the role or left behind, and it advises
 * nothing that the person cannot do. The links are collected from the pages themselves, so a later one is found too.
 */
export async function walkEverywhere(page: Page, webUrl: string, person: { readonly token: string }, { roles, ownerToken, also = [] }: WalkOptions): Promise<Walk> {
  const data = watchData(page);
  const advice = forbiddenAdvice(roles);
  const queue = ['/', '/me', ...also];
  const known = new Set(queue);
  const ofShape = new Map<string, number>();
  const texts = new Map<string, string>();
  for (const address of queue) {
    data.refused.length = 0;
    await openAs(page, person, webUrl, address.slice(1));
    await expectSettled(page);
    await unfold(page);
    const main = page.getByRole('main');
    await expect.soft(heading(page, CLOSED), `${address} is closed`).toHaveCount(0);
    await expect.soft(heading(page, /не найден|нет такого|нет такой/i), `${address} is not there`).toHaveCount(0);
    await expect.soft(main, address).not.toContainText(COMMON_THING);
    await expect.soft(main, address).not.toContainText(/не удалось/i);
    expect.soft(data.refused, `${address} asks for what is closed`).toEqual([]);
    const text = await main.innerText();
    texts.set(address, text);
    for (const pattern of advice) expect.soft(pattern.exec(text)?.[0], `${address} advises what is closed`).toBeUndefined();
    expect.soft(await findLeftovers(page), address).toEqual([]);
    const links = await linksOf(page, webUrl);
    const disabled = await findDisabled(page);
    if (disabled.length > 0) {
      await openAs(page, { token: ownerToken }, webUrl, address.slice(1));
      await expectSettled(page);
      const ofOwner = await findDisabled(page);
      expect.soft(disabled.filter((name) => !ofOwner.includes(name)), `${address}: disabled`).toEqual([]);
    }
    for (const link of links) {
      const shape = shapeOf(link);
      if (known.has(link) || (ofShape.get(shape) ?? 0) >= MOST_OF_ONE_SHAPE) continue;
      known.add(link);
      ofShape.set(shape, (ofShape.get(shape) ?? 0) + 1);
      queue.push(link);
    }
  }
  return { visited: queue, texts };
}

/**
 * The blocks of the roles in the form of a person: each is the smallest part with its «Роль» and its «Убрать роль». They
 * are marked anew at every call, so call it after each change of their number.
 */
export async function roleBlocks(page: Page): Promise<Locator[]> {
  const main = page.getByRole('main');
  const remove = main.getByRole('button', { name: REMOVE_ROLE });
  const count = await remove.count();
  await main.locator(`[${BLOCK}]`).evaluateAll((blocks, mark) => {
    for (const block of blocks) block.removeAttribute(mark);
  }, BLOCK);
  for (let index = 0; index < count; index += 1) {
    await remove.nth(index).evaluate(
      (button, { mark, number }) => {
        let block = button.parentElement;
        while (block && !block.querySelector('select')) block = block.parentElement;
        block?.setAttribute(mark, String(number));
      },
      { mark: BLOCK, number: index },
    );
  }
  return Array.from({ length: count }, (_block, index) => main.locator(`[${BLOCK}="${index}"]`));
}

export function roleChoice(block: Locator): Locator {
  return block.getByRole('combobox', { name: 'Роль' });
}

/** «Добавить роль», and the block that has come with it. */
export async function addRoleBlock(page: Page): Promise<Locator> {
  const remove = page.getByRole('main').getByRole('button', { name: REMOVE_ROLE });
  const before = await remove.count();
  await page.getByRole('main').getByRole('button', { name: ADD_ROLE }).click();
  await expect(remove).toHaveCount(before + 1);
  const block = (await roleBlocks(page)).at(-1);
  if (!block) throw new Error('No block has come');
  return block;
}

/** A role and its venue in a block. */
export async function fillRoleBlock(block: Locator, title: string, venueName: string): Promise<void> {
  await roleChoice(block).selectOption({ label: title });
  await block.getByRole('radio', { name: /выбрать/i }).check();
  await block.getByRole('checkbox', { name: venueName }).check();
}

export function saveButton(page: Page): Locator {
  return page.getByRole('main').getByRole('button', { name: /сохранить|записать|исправить/i });
}

/** The names that a field of choice offers, without the one that says to choose. */
export async function optionsOf(field: Locator): Promise<string[]> {
  await expect(field).toBeVisible();
  return field.locator('option:not([value=""])').allTextContents();
}
