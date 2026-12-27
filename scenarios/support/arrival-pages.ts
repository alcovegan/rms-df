import { expect, type Locator } from '@playwright/test';

import { PurchasePages } from './purchase-pages.js';
import type { Named } from './stock-api.js';
import { ITEM, WAREHOUSE, WHO } from './stock-pages.js';

/** The clock on the wall of the reader in most scenarios. Never UTC: a moment taken for UTC would look right then. */
export const MOSCOW = 'Europe/Moscow';

/** «Когда привезли» */
const WHEN = /когда привезли/i;
const NOW = /^\s*сейчас/i;
const EARLIER = /^\s*раньше/i;
export type When = 'now' | 'earlier';
const WORDS: Readonly<Record<When, { readonly name: RegExp; readonly option: string }>> = {
  now: { name: NOW, option: 'Сейчас' },
  earlier: { name: EARLIER, option: 'Раньше' },
};
/** Fields of the browser itself: one for both, or a day and a time. */
const MOMENT_FIELDS = 'input[type="datetime-local"], input[type="date"], input[type="time"]';

export const COUNTED = /счита(ли|н)|подсч[её]т/i;
/** A count and its time in one sentence. */
export const ANY_COUNT = /(счита(ли|н)|подсч[её]т)[^.]*\d{1,2}:\d{2}/i;
/**
 * Hint 1 asks whether the goods were among what was counted, and tells what to do in both cases. The time alone decides
 * nothing: a count takes an hour, and what was brought meanwhile may not be in it.
 */
export const CHOOSE_EARLIER = /выб[а-яё]+[^.]{0,20}раньше/i;
export const IF_NOT_THEN_NOW = /если[^.]*(?<![а-яё])не(?![а-яё])[^.]*сейчас/i;
export const JUDGED_BY_THE_CLOCK = /если[^.]{0,40}прив[её]зли[^.]{0,15} раньше/i;
/** With «Раньше»: on which side of the count the typed moment is, and what that means for the stock. */
export const BEFORE_COUNT = /(?<![а-яё])до [^.]{0,30}(подсч[её]т|счита)[^.]*не (измен|увелич|прибав)/i;
export const AFTER_COUNT = /(?<![а-яё])после [^.]{0,30}(подсч[её]т|счита)[^.]*(?<!не )(прибав|добав|увелич)/i;
/** Below the empty field: nobody has to remember the minute. */
export const SIDE_MATTERS = /точн[^]{0,60}(до[^.]*подсч[её]т[^.]*после|после[^.]*подсч[её]т[^.]*до)/i;
/** Hint 1 about an opening balance: it was entered lately, and it may contain the goods already. */
export const OPENED_LATELY = /начальн[а-яё]+ остат[^.]*\d{1,2}:\d{2}[^]*(убер|убра|удал)/i;
/** Hint 2, and the words after `before_first_stocktake`. */
export const IN_OPENING_BALANCE = /начальн[а-яё]+ остат/i;
export const TAKE_OUT = /убер[а-яё]+|убра(ть|в)|удал[а-яё]+/i;
/** A stock before the receipt: nobody can tell it for an item that was counted since. */
export const BEFORE_AND_AFTER = /(?<![а-яё])(было|стало)(?![а-яё])/i;
/** After recording: the receipt has not changed what was counted. Of a form that is still open «не изменится» is said. */
export const NOT_MORE = /не ((увеличи|измени|прибави)л[а-яё]*|вырос|стал[аои]?)(?![а-яё])/i;
/** And if the goods were not among what was counted after all. */
export const NOT_COUNTED_THEN = /если[^.]*(?<![а-яё])не(?![а-яё])[^.]*посчита[а-яё]*[^.]*(ещё раз|заново|снова)/i;
/** What to do with a receipt that somebody has forgotten: record it with the time when the goods came. */
export const TIME_OF_ARRIVAL = /(врем|когда|раньше)[^.]{0,80}прив[еёо]з|прив[еёо]з[^.]{0,80}(врем|когда|раньше)/i;

function partsOf(iso: string, timeZone: string): Readonly<Record<string, string>> {
  const format = new Intl.DateTimeFormat('en-CA', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  return Object.fromEntries(format.formatToParts(new Date(iso)).map(({ type, value }) => [type, value]));
}

/** The moment as somebody there types it, `2026-12-27T08:30`. */
export function typed(iso: string, timeZone = MOSCOW): string {
  const { year, month, day, hour, minute } = partsOf(iso, timeZone);
  return `${year}-${month}-${day}T${hour}:${minute}`;
}

/** What is sent for a typed moment: nobody types seconds. */
export function wholeMinute(iso: string): string {
  return `${iso.slice(0, 16)}:00.000Z`;
}

/** «27 декабря, 08:30» or «27 декабря в 08:30» for somebody there. «Сегодня», «вчера» or the time alone only if that is true now. */
export function shownMoment(iso: string, { timeZone = MOSCOW, now = new Date().toISOString() }: { readonly timeZone?: string; readonly now?: string } = {}): RegExp {
  const dayOf = (moment: string) => typed(moment, timeZone).slice(0, 10);
  const date = new Date(iso).toLocaleDateString('ru-RU', { timeZone, day: 'numeric', month: 'long' });
  const time = typed(iso, timeZone).slice(11).replace(/^0/, '0?');
  const isToday = dayOf(iso) === dayOf(now);
  const isYesterday = dayOf(iso) === dayOf(new Date(Date.parse(now) - 86_400_000).toISOString());
  const days = [`(?<!\\d)${date}( \\d{4})?`, ...(isToday ? ['сегодня'] : []), ...(isYesterday ? ['вчера'] : [])];
  return new RegExp(`(${days.join('|')})(,| в|, в)? ${time}(?!\\d)${isToday ? `|(?<![\\d:])${time}(?![\\d:])` : ''}`, 'i');
}

/** The pattern of one thing right after the other one, within a sentence. */
export function together(one: RegExp, other: RegExp): RegExp {
  return new RegExp(`(${one.source})[^.]{0,60}?(${other.source})`, 'i');
}

export interface ArrivedLine {
  readonly item: Pick<Named, 'name'>;
  readonly quantity: string;
  readonly price: string;
}

/** The form of a receipt with «Когда привезли». */
export class ArrivalPages extends PurchasePages {
  #option(when: When): Locator {
    const { name } = WORDS[when];
    return this.main.getByRole('radio', { name }).or(this.main.getByRole('button', { name })).or(this.main.getByRole('tab', { name })).first();
  }

  get #list(): Locator {
    return this.main.getByRole('combobox', { name: WHEN });
  }

  /** The question itself, whatever a person answers it with. */
  get question(): Locator {
    return this.main.getByText(WHEN).first();
  }

  /** What a finger has to hit: the label of a radio button that cannot be seen itself, or the button. */
  async target(when: When): Promise<Locator> {
    const option = this.#option(when);
    await expect(option).toBeAttached();
    const label = this.main.locator('label').filter({ hasText: WORDS[when].name });
    return (await label.count()) > 0 ? label.first() : option;
  }

  async chooseWhen(when: When): Promise<void> {
    await expect(this.question).toBeVisible();
    if ((await this.#list.count()) > 0) return this.choose(WHEN, WORDS[when].option);
    await (await this.target(when)).click();
  }

  async chosenWhen(): Promise<When | undefined> {
    await expect(this.question).toBeVisible();
    if ((await this.#list.count()) > 0) return NOW.test(await this.chosen(WHEN)) ? 'now' : 'earlier';
    const isChosen = (when: When) =>
      this.#option(when).evaluate((element) => (element instanceof HTMLInputElement ? element.checked : ['aria-checked', 'aria-pressed', 'aria-selected'].some((name) => element.getAttribute(name) === 'true')));
    const [isNow, isEarlier] = [await isChosen('now'), await isChosen('earlier')];
    if (isNow === isEarlier) return undefined;
    return isNow ? 'now' : 'earlier';
  }

  async isWhenOpen(): Promise<boolean> {
    if ((await this.#list.count()) > 0) return this.isChoiceOpen(WHEN);
    return this.#option('now').isEnabled();
  }

  get momentFields(): Locator {
    return this.main.locator(MOMENT_FIELDS);
  }

  /** Those that a person sees: a page may keep the others and hide them. */
  get shownMomentFields(): Locator {
    return this.momentFields.filter({ visible: true });
  }

  /** `2026-12-27T08:30`, or empty while something is missing. */
  async moment(): Promise<string> {
    await expect(this.momentFields.first()).toBeVisible();
    const values = await this.momentFields.evaluateAll((fields) => fields.map((field) => (field instanceof HTMLInputElement ? field.value : '')));
    return values.includes('') ? '' : values.join('T').slice(0, 16);
  }

  async typeMoment(local: string): Promise<void> {
    await expect(this.momentFields.first()).toBeVisible();
    if ((await this.momentFields.count()) === 1) return this.momentFields.fill(local);
    const [day = '', time = ''] = local.split('T');
    await this.main.locator('input[type="date"]').fill(day);
    await this.main.locator('input[type="time"]').fill(time);
  }

  /** «Раньше» and the moment. */
  async cameAt(local: string): Promise<void> {
    await this.chooseWhen('earlier');
    await this.typeMoment(local);
  }

  /** Everything that a person reads right beside the fields of the moment. */
  async textsNearMoment(): Promise<string[]> {
    const near = [];
    for (const field of await this.momentFields.all()) near.push(...(await this.textsNear(field)));
    return [...new Set(near)];
  }

  /** What stands there now and did not stand there before. */
  async newsNearMoment(calm: readonly string[]): Promise<string> {
    return (await this.textsNearMoment()).filter((one) => !calm.includes(one)).join(' ');
  }

  async fillReceipt(who: string, warehouse: Pick<Named, 'name'>, ...lines: readonly ArrivedLine[]): Promise<void> {
    await this.choose(WHO, who);
    await this.choose(WAREHOUSE, warehouse.name);
    for (const [index, { item, quantity, price }] of lines.entries()) {
      if (index > 0) await this.addLine();
      await this.fillLine({ item: item.name, quantity, price }, index);
    }
  }

  async chooseItem(item: Pick<Named, 'name'>, index = 0): Promise<void> {
    await this.choose(ITEM, item.name, index);
  }
}
