import { expect, type Locator } from '@playwright/test';

import { plainSpaces } from './app-page.js';
import { shownFound } from './count-pages.js';
import { named } from './kitchen-pages.js';
import { MorningPages } from './morning-pages.js';
import { openPage } from './open-page.js';
import { giveOwnClock } from './phone-clock.js';
import { NOW } from './prepared-shortages.js';
import type { Named } from './stock-api.js';
import { PERSON_FIELDS, shownQuantity } from './stock-pages.js';

/**
 * The page has to notice by itself what somebody else has done. The shared system collects the open shortages of every
 * scenario, and a page with more than a hundred of them asks less often: every 15 s.
 */
export const LONG_LIST_UPDATE_TIMEOUT_MS = 25_000;
export const SHORTAGES_ADDRESS = 'shortages';
const HEADING = /^недостачи$/i;
/** The heading of the card on the morning screen, and the cards around it. */
const CARD = /^недостач/i;
const OTHER_CARDS = '^(фудкост|выручка|заведения|разобрать сегодня)';

/** What a shortage is, and that it is another matter than the overspend. */
export const WHAT_IT_IS = /посчитали меньше, чем должно быть по уч[её]ту/i;
export const NOT_IN_OVERSPEND = /в переплату[^.]{0,20}не вход/i;
/** Somebody may have marked everything as reviewed, and the goods are still missing. So the page says no more than this. */
export const NO_SHORTAGES = /неразобранных недостач нет(?![а-яё])/i;
/** Any claim that nothing is missing, but not «Недостачи не загрузились: нет ответа». */
export const CLAIMS_NONE = /недостач(?![а-яё])[^.]{0,20} нет(?![а-яё])/i;
/** More than RMS knows. */
export const NONE_AT_ALL = /(?<!неразобранных )недостач нет(?![а-яё])/i;
export const NEVER_COUNTED = /товар[^.]{0,20}(ещё )?не считали|ещё (ни разу )?не считали/i;
export const ALL_REVIEWED = /все недостачи разобраны/i;
/** On the list itself, whoever opens it anew: nobody has said whether it tells what was reviewed or what is not there. */
export const NOTHING_LEFT = new RegExp(`${NO_SHORTAGES.source}|${ALL_REVIEWED.source}`, 'i');
/** Of the card alone, while the rest of the page stands. */
export const CARD_FAILS = /недостач[^.]{0,80}(не (удалось|загруз|получ|отвеча|ответил|можем|знаем|известн)|недоступ|неизвестн)|(не (удалось|загруз|получ|можем|знаем)|недоступ|неизвестн)[^.]{0,80}недостач/i;
export const LOOK_AT_ALL = /посмотреть/i;
export const WHO_REVIEWED = /кто разобрал/i;
PERSON_FIELDS.add(WHO_REVIEWED);
export const OPEN_RESULT = /открыть итог/i;
/** Where it goes, and what does not change. */
export const INTO_JOURNAL = /журнал/i;
export const NOTHING_CHANGES = /(остат|склад|количеств)[^.]{0,80}(не (из)?мен|прежн|тот же|те же)|не (из)?мен[^.]{0,80}(остат|склад|количеств)/i;
/** After recording. The button «Отметить разобранными» says something else. */
export const DONE = /отмечен|отметили|записали|записано|готово|все недостачи разобраны/i;
/** Somebody else was faster, or something from before the count came late. */
export const CHANGED_MEANWHILE = /измени|уже (разобра|отмет|отмеч)|друг(ой|ая|ие|им) |обновил/i;
/** So many shortages go in one review. */
export const MOST_AT_ONCE = /(не больше|не более|максимум|самое большее|только|до|по|первые) 200(?!\d)|200(?!\d)[^.]{0,30}за (один )?раз/i;
export const NOTHING_CHOSEN = /выберите|отметьте|ничего не выбра|не выбран/i;

/** Reasons that nobody has calculated, and somebody whom nobody knows. */
export const REASONS = /украл|украд|краж|воров|порч|испорти|испорч|протух|просроч|кто-то/i;
/** On the morning screen the overspend stands beside it, but only the shortage may say that they are apart. */
export const OVERSPEND = /переплат/i;
const CAUSE = /из-за|потому|поэтому|причин|привел|вызва|объясня/i;

/** «При прошлом подсчёте, 24 декабря, было на 28 кг больше, чем по учёту.» Of the next one with «следующем». */
export function shownSurplus(side: 'before' | 'after', day: string, quantity: string, unit = 'kg'): RegExp {
  return new RegExp(`при ${side === 'before' ? 'прошлом' : 'следующем'} подсч[её]те, ${day}, было на ${shownQuantity(quantity, unit).source} больше, чем по уч[её]ту`, 'i');
}
/** Any hint at a surplus. */
export const SURPLUS_HINT = /(прошл|следующ)[а-яё]+ подсч[её]т|вместе/i;
/** «Вместе не хватает 0,8 кг», «Вместе с прошлым подсчётом не хватает 0,8 кг» */
export function shownTogether(quantity: string, unit = 'kg'): RegExp {
  return new RegExp(`вместе[^.]{0,60}не хватает[^\\d]{0,5}${shownQuantity(quantity, unit).source}`, 'i');
}
export const NOTHING_TOGETHER = /вместе[^.]{0,60}недостачи нет/i;
export const MAYBE_MISTYPED = /возможно, ошиблись числом или поздно записали при[её]мку/i;
/** «Сложили 2 подсчёта, сделанных в пределах 12 часов. В итоге каждого число своё.» */
export function shownAddedUp(count: number, word: string): RegExp {
  return new RegExp(`сложили ${count} ${word}(?![а-яё])[^.]{0,40}12 часов[^.]{0,10}\\. в итоге каждого число сво[её]`, 'i');
}
export const ADDED_UP = /сложили/i;
/** Exactly 12 hours are not less than 12. */
export const LESS_THAN_12 = /меньше 12 часов/i;
/** In the row of a shortage that somebody had chosen before its quantity changed. */
export const LOOK_AGAIN = /количество изменилось, посмотрите ещ[её] раз/i;
export const CANNOT_BE_UNDONE = /(снять|вернуть|отменить)[^.]{0,40}нельзя|нельзя[^.]{0,40}(снять|вернуть|отменить)/i;

/** «После разбора изменилась, была 0,8 кг» */
export function shownReviewedBefore(quantity: string, unit = 'kg'): RegExp {
  return new RegExp(`после разбора измени[а-яё]*[^.]{0,20}был[аои]?[^\\d]{0,5}${shownQuantity(quantity, unit).source}`, 'i');
}

/** «не хватает 0,8 кг» */
export function shownMissing(quantity: string, unit = 'kg'): RegExp {
  return new RegExp(`не хватает[^\\d]{0,10}${shownQuantity(quantity, unit).source}`, 'i');
}

/** «Выбрано 2 на 312,48 ₽» */
export function shownChosen(count: number, kopecks: string): RegExp {
  return new RegExp(`выбрано[^\\d]{0,5}${count}(?!\\d)[^\\d]{0,20} на[^\\d]{0,3}${shownFound(kopecks).source}`, 'i');
}

/** Sentences that make one loss the reason of the other. */
export function sentencesOfBoth(text: string, ...sums: readonly RegExp[]): string[] {
  return text.split(/[.!?] /).filter((sentence) => {
    const hasBothSums = sums.length > 1 && sums.every((sum) => sum.test(sentence));
    return hasBothSums || (/недостач|не хватает/i.test(sentence) && OVERSPEND.test(sentence) && CAUSE.test(sentence));
  });
}

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Card {
  readonly text: string;
  readonly box: Box;
  readonly color: readonly number[];
}

/** Pages of ticket 11 on top of the earlier ones. */
export class ShortagesPages extends MorningPages {
  /** The browser lives at the moment of the prepared answers. Before the first page is opened. */
  liveAt(iso: string = NOW): Promise<void> {
    return giveOwnClock(this.page, Date.parse(iso) - Date.now());
  }

  override get mainButton(): Locator {
    return this.main.getByRole('button', { name: /^(?!.*(^|[^а-яё])вс[её]([^а-яё]|$)).*(отметить|повтор|отправ|записыва)/i }).and(this.page.locator(':not([aria-pressed])'));
  }

  /** Every line of the content that a person reads. */
  async lines(): Promise<ReadonlySet<string>> {
    return new Set((await this.main.innerText()).split('\n').map(plainSpaces));
  }

  /** What the page always says is no news: the words have to stand in a line that was not there before. */
  async expectNews(before: ReadonlySet<string>, words: RegExp): Promise<void> {
    await expect.poll(async () => [...(await this.lines())].some((line) => !before.has(line) && words.test(line)), `the page says something new like ${String(words)}`).toBe(true);
  }

  get shortagesHeading(): Locator {
    return this.page.getByRole('heading', { name: HEADING, level: 1 });
  }

  async openShortages(): Promise<void> {
    await openPage(this.page, `${this.webUrl}${SHORTAGES_ADDRESS}`);
    await expect(this.shortagesHeading).toBeVisible();
  }

  /** The way from the card to all shortages. */
  get wayToShortages(): Locator {
    return this.main.locator(`a[href="/${SHORTAGES_ADDRESS}"]`).first();
  }

  get wayToCount(): Locator {
    return this.main.locator('a[href^="/stock/count"]').first();
  }

  get cardHeading(): Locator {
    return this.part(CARD);
  }

  /** The card «Недостача» of the morning screen. */
  card(): Promise<Card> {
    return this.cardAround(this.cardHeading, OTHER_CARDS);
  }

  /**
   * A card of the morning screen: the largest part of the page around its heading that has none of the other cards in it.
   * Its text, where it stands, and the colour that is really painted below it.
   */
  protected async cardAround(cardHeading: Locator, otherCards: string): Promise<Card> {
    await expect(cardHeading).toBeVisible();
    const card = await cardHeading.evaluate((heading, others) => {
      const isOther = new RegExp(others, 'i');
      const hasOther = (element: Element) => [...element.querySelectorAll('h1, h2, h3, h4')].some((one) => one.matches('h1') || isOther.test(one.textContent?.trim() ?? ''));
      let found = heading as HTMLElement;
      while (found.parentElement && !found.parentElement.matches('main') && !hasOther(found.parentElement)) found = found.parentElement as HTMLElement;
      const context = new OffscreenCanvas(1, 1).getContext('2d');
      if (!context) throw new Error('This browser has no 2D canvas');
      for (let element: Element | null = heading; element; element = element.parentElement) {
        const { backgroundColor } = getComputedStyle(element);
        if (/^(transparent|rgba\(0, 0, 0, 0\))$/.test(backgroundColor)) continue;
        context.fillStyle = backgroundColor;
        context.fillRect(0, 0, 1, 1);
        break;
      }
      const { x, y, width, height } = found.getBoundingClientRect();
      return { text: found.innerText, box: { x, y: y + window.scrollY, width, height }, color: [...context.getImageData(0, 0, 1, 1).data].slice(0, 3) };
    }, otherCards);
    return { ...card, text: plainSpaces(card.text) };
  }

  /** What chooses a shortage. It is called like its item. */
  checkbox(item: Pick<Named, 'name'>, index = 0): Locator {
    return this.main.getByRole('checkbox', { name: named(item) }).nth(index);
  }

  /** Chooses all of a warehouse, the first one of the page. */
  get chooseAll(): Locator {
    const name = /(^|[^а-яё])вс[её]([^а-яё]|$)/i;
    return this.main.getByRole('checkbox', { name }).or(this.main.getByRole('button', { name })).first();
  }

  async expectChosen(...items: readonly Pick<Named, 'name'>[]): Promise<void> {
    for (const item of items) await expect(this.checkbox(item), item.name).toBeChecked();
    await expect.poll(() => this.chosenNames(), 'and no other one').toHaveLength(items.length);
  }

  /** Only of the shortages: what chooses all of a warehouse is not one of them. */
  async chosenNames(): Promise<string[]> {
    const chosen = await this.main.getByRole('checkbox', { checked: true }).evaluateAll((all) =>
      all.map((one) => one.getAttribute('aria-label') ?? (one instanceof HTMLInputElement ? [...(one.labels ?? [])].map((label) => label.textContent ?? '').join(' ') : (one.textContent ?? ''))),
    );
    return chosen.filter((name) => !/(^|[^а-яё])вс[её]([^а-яё]|$)/i.test(name));
  }

  /** Where the row of an item stands, and where this text is in it. The row is the smallest part of the page around its box that has the text. */
  async placeIn(item: Pick<Named, 'name'>, text: string): Promise<{ readonly row: Box; readonly spot: Box }> {
    const checkbox = this.checkbox(item);
    await checkbox.scrollIntoViewIfNeeded();
    const place = await checkbox.evaluate((box, wanted) => {
      const plain = (value: string) => value.replaceAll(/\s+/g, ' ');
      let row: Element = box;
      while (row.parentElement && !plain((row as HTMLElement).innerText ?? '').includes(wanted)) row = row.parentElement;
      const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      const measured = ({ x, y, width, height }: DOMRect) => ({ x, y, width, height });
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!plain(node.textContent ?? '').includes(wanted)) continue;
        range.selectNodeContents(node);
        const [first] = range.getClientRects();
        if (first) return { row: measured(row.getBoundingClientRect()), spot: measured(first) };
      }
      return undefined;
    }, text);
    if (!place) throw new Error(`The row of «${item.name}» has no text of its own with «${text}»`);
    return place;
  }

  /** A thumb on this text of the row. */
  async tapOn(item: Pick<Named, 'name'>, text: string): Promise<void> {
    const { spot } = await this.placeIn(item, text);
    await this.page.touchscreen.tap(spot.x + spot.width / 2, spot.y + spot.height / 2);
  }

  /**
   * Whether a person sees this text of the row without touching the screen: nothing stands over it, not even the bar. Nothing
   * is scrolled for it.
   */
  isInSight(item: Pick<Named, 'name'>, text: string): Promise<boolean> {
    return this.checkbox(item).evaluate((box, wanted) => {
      const plain = (value: string) => value.replaceAll(/\s+/g, ' ');
      let row: Element = box;
      while (row.parentElement && !plain((row as HTMLElement).innerText ?? '').includes(wanted)) row = row.parentElement;
      const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!plain(node.textContent ?? '').includes(wanted)) continue;
        range.selectNodeContents(node);
        return [...range.getClientRects()].every(({ left, right, top, bottom }) =>
          [top + 1, bottom - 1].every((y) => {
            const seen = document.elementFromPoint((left + right) / 2, y);
            return seen !== null && (seen.contains(node) || row.contains(seen));
          }),
        );
      }
      return false;
    }, text);
  }

  /** In how many lines the smallest part of the page with all these words stands. */
  async countLines(...patterns: readonly RegExp[]): Promise<number> {
    const block = await this.waitForBlock(patterns);
    return this.main.evaluate((main, text) => {
      const plain = (value: string) => value.replaceAll(/\s+/g, ' ').trim();
      const found = [...main.querySelectorAll<HTMLElement>('*')].filter((one) => one instanceof HTMLElement && plain(one.innerText) === text).at(-1);
      if (!found) throw new Error(`There is no «${text}»`);
      const range = document.createRange();
      range.selectNodeContents(found);
      const lines: number[] = [];
      for (const { top, bottom, width } of [...range.getClientRects()].toSorted((one, other) => one.top - other.top)) {
        const middle = (top + bottom) / 2;
        if (width > 1 && !lines.some((line) => Math.abs(line - middle) < 8)) lines.push(middle);
      }
      return lines.length;
    }, block.text);
  }

  /** The way to the count that has found it. */
  resultLink(countId: string): Locator {
    return this.main.locator(`a[href$="/stock/count/${countId}"]`).first();
  }

  /** Everything between two texts of the page, for example what belongs to one warehouse. */
  async textBetween(from: string, to?: string): Promise<string> {
    const text = plainSpaces(await this.main.innerText());
    const start = text.indexOf(from);
    if (start < 0) throw new Error(`There is no «${from}» in: ${text}`);
    const end = to === undefined ? -1 : text.indexOf(to, start + from.length);
    return end < 0 ? text.slice(start) : text.slice(start, end);
  }
}
