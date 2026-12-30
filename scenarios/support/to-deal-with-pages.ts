import { expect, type Locator } from '@playwright/test';

import { plainSpaces } from './app-page.js';
import { shownFound } from './count-pages.js';
import { named } from './kitchen-pages.js';
import { openPage } from './open-page.js';
import { type Card, ShortagesPages } from './shortages-pages.js';
import type { Named } from './stock-api.js';
import { UNITS } from './stock-pages.js';

export const RISES_ADDRESS = 'price-rises';
const HEADING = /^подорожавшие товары$/i;
/** The heading of the card on the morning screen, and the cards around it. */
const CARD = /^разобрать сегодня/i;
const OTHER_CARDS = '^(фудкост|выручка|заведения|недостач)';

export const NOTHING_TO_DO = /разбирать нечего/i;
/** Only if RMS knows that nothing is missing either. */
export const NOTHING_AT_ALL = /(?<!больше )разбирать нечего/i;
/** There is an open shortage, or nobody knows whether there is one. */
export const NOTHING_ELSE = /больше разбирать нечего/i;
/** Of the card alone, while the rest of the page stands. */
export const TO_DO_FAILS = /(разобр|дел[оаи]?(?![а-яё])|список|подорожа)[^.]{0,80}(не (удалось|загруз|получ|отвеча|ответил|можем|знаем|известн)|недоступ|неизвестн)|(не (удалось|загруз|получ|можем|знаем)|недоступ|неизвестн)[^.]{0,80}(разобр|дел[оаи]?(?![а-яё])|список|подорожа)/i;
/** Whatever the gender of the item is: «подорожало», «подорожала», «Подорожало: …». */
export const GREW_DEARER = /подорожал/i;
export const DEARER_DELIVERIES = /дороже/i;
export const BELOW_ZERO_BY_BOOKS = /по уч[её]ту[^.]{0,20}(меньше|ниже) нуля/i;
/** Nobody knows it for sure, so the page says so. */
export const PROBABLY = /скорее всего|похоже|возможно|вероятно/i;
export const FORGOTTEN_RECEIPT = /при[её]мк/i;
export const FORGOTTEN_COOKING = /приготовлени/i;
export const RMS_DOES_NOT_KNOW = /RMS не знает/i;
export const IN_28_DAYS = /за (последние )?28 дней/i;
export const COST_NOT_COUNTED = /себестоимост[^.]{0,30}не (посчита|счита|рассчита|известн)|не (посчита|счита|рассчита|известн)[^.]{0,30}себестоимост/i;
export const SHOW_MORE = /показать ещ[её]/i;
/** What the mark means: RMS compares with the new price, «сравнит» or «сравнивает». */
export const FROM_NOW_ON = /сравни(т|ва)[^.]{0,60}нов(ой|ую|ая|ыми?) цен|нов(ой|ую|ая|ыми?) цен[^.]{0,60}сравни(т|ва)|сравни(т|ва)[^.]{0,40}(с ней|с этой цен)/i;
/** Prices that grow in small steps never come back, so nobody may promise it. */
export const PROMISES_TOO_MUCH = /ещ[её] больше чем на 10/i;
/** When reviewed goods come back: the next receipt decides. */
export const BACK_WHEN_DEARER = /следующ[а-яё]+ (поставка|при[её]мка)[^.]{0,30}дороже[^.]{0,20}больше чем на 10 ?%[^.]{0,40}снова/i;
/** A row like this may come from a slip of the hand, and that can be repaired. */
export const CORRECT_IT_FIRST = /ошибк[^.]{0,40}сначала исправьте/i;
export const CORRECT_THE_PRICE = /^исправить цену$/i;
export const TELL_WHOM = /сообщите тому, кто настраивает систему/i;
export const NO_RISES = /(подорожавш|подорожани|подорожал)[^.]{0,40} нет(?![а-яё])|нет[^.]{0,40}(подорожавш|подорожани)|ничего не подорожал|вс[её] разобран|все подорожа[а-яё]+ [^.]{0,20}разобран|разбирать нечего/i;
/** After recording. The button «Отметить разобранными» says something else. */
export const RISES_DONE = /отмечен|отметили|записали|записано|готово|вс[её][^.]{0,30} разобран|разбирать нечего/i;
/** A chosen rise is another one now: another receipt or another price. */
export const SEE_AGAIN = /измени[а-яё]*[^.]{0,30}(посмотр|проверь)|(посмотр|проверь)[^.]{0,30}ещ[её] раз/i;
/** Guesses and reproaches. */
export const BLAMED = /украл|краж|воров|обман|виноват|по вине|завыси|накрути|ошибся|кто-то|из-за (того|повара|поставщика)|переплатил/i;
/** What stands in a card of its own. */
export const ABOUT_SHORTAGES = /недостач|не хватает/i;

function grouped(whole: string): string {
  return whole.replaceAll(/\B(?=(\d{3})+$)/g, ' ');
}

/** «340 ₽», «12,35 ₽», «106,67 ₽»: a whole price may stand there with its kopecks or without them. */
function priceSource(kopecks: string): string {
  const [whole = '', fraction = ''] = kopecks.split('.');
  return `(?<![\\d,.])${grouped(whole)}${Number(fraction) === 0 ? '(,00)?' : `,${fraction.padEnd(2, '0')}`} ₽`;
}

/** «Было 340 ₽, стало 386 ₽ за кг», whatever stands between the numbers. */
export function shownNewPrice(earlier: string, now: string, unit = 'kg'): RegExp {
  return new RegExp(`(было|с) [^\\d]{0,5}${priceSource(earlier)}[^\\d]{0,20}(стало|до|→|теперь)[^\\d]{0,5}${priceSource(now)} ?(за |\\/ ?)${UNITS[unit]}`, 'i');
}

/** «дороже на 1 748 ₽» */
export function shownExtraCost(kopecks: string): RegExp {
  return new RegExp(`(дороже|больше|доплатили|переплат)[^\\d]{0,20}${shownFound(kopecks).source}|${shownFound(kopecks).source}[^\\d]{0,20}(дороже|больше)`, 'i');
}

/** «−3,4 л», with a minus of any kind. */
export function shownMinus(quantity: string, unit = 'kg'): RegExp {
  const [whole = '', fraction] = quantity.replace('-', '').split('.');
  return new RegExp(`[-−–] ?${grouped(whole)}${fraction === undefined ? '' : `,${fraction}`} ${UNITS[unit]}(?![а-яё])`, 'i');
}

/** «Показать ещё 3» */
export function shownRest(count: number): RegExp {
  return new RegExp(`показать ещ[её] ${count}(?!\\d)`, 'i');
}

/** Pages of ticket 15 on top of the earlier ones. */
export class ToDealWithPages extends ShortagesPages {
  get toDoHeading(): Locator {
    return this.part(CARD);
  }

  /** The card «Разобрать сегодня» of the morning screen. */
  toDo(): Promise<Card> {
    return this.cardAround(this.toDoHeading, OTHER_CARDS);
  }

  /** A row of the card: the whole of it is a link. */
  row(words: RegExp | string): Locator {
    return this.main.getByRole('link').filter({ hasText: typeof words === 'string' ? named({ name: words }) : words }).first();
  }

  /** Everything that a person reads in the row. */
  async rowText(words: RegExp | string): Promise<string> {
    const row = this.row(words);
    await expect(row).toBeVisible();
    return plainSpaces(await row.innerText());
  }

  get showMore(): Locator {
    return this.main.getByRole('button', { name: SHOW_MORE });
  }

  /** In which order these words stand in the card. */
  async orderOf(names: readonly string[]): Promise<string[]> {
    const { text } = await this.toDo();
    return names.filter((name) => text.includes(name)).toSorted((one, other) => text.indexOf(one) - text.indexOf(other));
  }

  /** What the sign of the row is drawn with, without its colour. */
  sign(words: RegExp | string): Promise<string> {
    return this.row(words).locator('svg').first().evaluate((sign) => [...sign.querySelectorAll('*')].map((part) => `${part.tagName} ${['d', 'x', 'y', 'cx', 'cy', 'r', 'points', 'width', 'height', 'x1', 'x2', 'y1', 'y2'].map((name) => part.getAttribute(name) ?? '').join(' ')}`).join(';'));
  }

  /** «Выбрано 2» at the lower edge. If a sum stands behind it, it has to be the right one. */
  async expectChoice(count: number, kopecks: string): Promise<void> {
    const wrong = async (): Promise<string | undefined> => {
      const text = await this.text();
      const [bar, shown, sum] = /выбрано[^\d]{0,5}(\d+)(?: на [^\d]{0,12}(\d[\d ]*(?:,\d+)? ₽))?/i.exec(text) ?? [];
      if (bar === undefined) return `nothing is chosen in: ${text}`;
      return Number(shown) === count && (sum === undefined || shownFound(kopecks).test(sum)) ? undefined : bar;
    };
    await expect.poll(wrong, `chosen: ${count}, ${kopecks}`).toBeUndefined();
  }

  async expectNoChoice(): Promise<void> {
    await this.expectNoText(/выбрано[^\d]{0,5}[1-9]/i);
  }

  /** The bar at the lower edge may stand over the row, and nobody taps what they do not see. */
  override async tapOn(item: Pick<Named, 'name'>, text: string): Promise<void> {
    await this.checkbox(item).evaluate((box) => box.scrollIntoView({ block: 'center' }));
    await super.tapOn(item, text);
  }

  get risesHeading(): Locator {
    return this.page.getByRole('heading', { name: HEADING, level: 1 });
  }

  async openRises(): Promise<void> {
    await openPage(this.page, `${this.webUrl}${RISES_ADDRESS}`);
    await expect(this.risesHeading).toBeVisible();
  }

  /** Beside the row of an item: the way to the correction of this receipt. */
  correctionOf(receiptId: string): Locator {
    return this.correctionLink(receiptId).and(this.main.getByRole('link', { name: CORRECT_THE_PRICE }));
  }

  /** The way from the card to the goods that have become dearer. */
  wayToRises(item: Pick<Named, 'name'>): Locator {
    return this.main.locator(`a[href^="/${RISES_ADDRESS}"]`).filter({ hasText: named(item) }).first();
  }
}
