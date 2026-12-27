import { randomBytes } from 'node:crypto';

import { expect } from '@playwright/test';

import { query } from './database.js';
import { allDigits, divide, type Fraction, fraction, isMore, kopecks, sumOf } from './exact-morning.js';
import { type ExactRise, exactRise, riseInPercent, shownPriceOf, toPriced } from './exact-price-rises.js';
import { dayAfter, KitchenApi } from './kitchen-api.js';
import { answerText } from './kitchen-system.js';
import { minutesTo } from './morning-system.js';
import type { Shop, TillDish } from './sales-system.js';
import { test as base } from './shortages-system.js';
import type { Named, StockItem, User } from './stock-api.js';
import { type ReviewedRise, type RiseReviewBody, riseReviewOf, type ShownBelowZero, type ShownRise, type ShownUnknownDishes, ToDealWithApi } from './to-deal-with-api.js';
import { plainAmount, tillTime } from './training-shifts.js';

export { expect } from '@playwright/test';

/** Today and the 27 days before it. */
export const SHOWN_DAYS_TO_DEAL_WITH = 28;
/** RMS notices a new match or a changed shift by itself. */
const NOTICED_TIMEOUT_MS = 30_000;
/** Of the money of a receipt divided by its quantity. */
const MOST_PLACES = 10;

/** Of the calendar of the venue. */
export function dayOf(iso: string): string {
  return tillTime(Date.parse(iso) - Date.now()).slice(0, 10);
}

function endsSoon({ top, bottom }: Fraction): boolean {
  return (top * 10n ** BigInt(MOST_PLACES)) % bottom === 0n;
}

/** All digits of the money, or its kopecks if a price behind it never ends: nobody can keep all digits of that. */
function moneyOf(amount: Fraction, { isExact }: Pick<ExpectedRise, 'isExact'>): string {
  return isExact ? allDigits(amount) : kopecks(amount);
}

/** A dish of the till that nobody has matched. Its name ends with a letter: a digit right before a number would look like a part of it. */
export function strangeDish(word = 'Блюдо'): TillDish {
  return { code: `чужое-${randomBytes(5).toString('hex')}`, name: `${word} ${randomBytes(3).toString('hex')} из кассы` };
}

interface Reviewed {
  readonly itemId: string;
  readonly receiptId: string;
  readonly price: Fraction;
}

interface ExpectedRise extends ExactRise {
  readonly item: StockItem;
  readonly since: string;
  readonly receipts: number;
  readonly lastReceiptId: string;
  /** The prices of all receipts of the item end. */
  readonly isExact: boolean;
}

type Prices = Pick<ShownRise, 'earlierPrice' | 'price' | 'extraCost'>;

/**
 * What the owner has to deal with at one shop: what the running system says about it and the same once more in fractions.
 * `check` compares every field of all three lists.
 */
export class Desk {
  readonly shop: Shop;
  readonly api: ToDealWithApi;
  readonly #reviews: Reviewed[] = [];
  readonly #suppliers = new Map<string, string>();
  readonly #strangers = new Set<string>();

  constructor(shop: Shop) {
    this.shop = shop;
    this.api = new ToDealWithApi(shop.trade.stock.api);
  }

  /** The `minutes` of the shop for a time of the venue, so many days ago. */
  async at(daysAgo: number, time = '12:00:00'): Promise<number> {
    return minutesTo(this.shop, `${dayAfter(await this.today(), -daysAgo)}T${time}`);
  }

  today(): Promise<string> {
    return new KitchenApi(this.shop.trade.stock.api).today();
  }

  /** One item with a receipt at each of the prices, so many kilograms each, the first one `prices.length` hours ago. */
  async item(prices: readonly string[], quantity = '10', unit: 'kg' | 'l' | 'piece' = 'kg'): Promise<StockItem> {
    const item = await this.shop.goods(unit);
    for (const [index, price] of prices.entries()) await this.shop.receive([[item, quantity, price]], (prices.length - index) * 60);
    return item;
  }

  /** The receipt was for an order from this supplier. */
  rememberSupplier(receiptId: string, supplier: Named): void {
    this.#suppliers.set(receiptId, supplier.name);
  }

  /** The dish is sold here, and RMS has never heard of it. Only of an unknown till nobody could find its row otherwise. */
  sells(...dishes: readonly TillDish[]): void {
    for (const { code } of dishes) this.#strangers.add(code);
  }

  /** What is open of every item. The last receipt before the days that count is where the comparison begins, as if somebody had reviewed it. */
  #openRises(today: string): ExpectedRise[] {
    const firstDay = dayAfter(today, 1 - SHOWN_DAYS_TO_DEAL_WITH);
    const byItem = Map.groupBy(this.shop.receipts, ({ itemId }) => itemId);
    return [...byItem].flatMap(([itemId, receipts]): ExpectedRise[] => {
      const beginning = receipts.findLastIndex(({ at }) => dayOf(new Date(at).toISOString()) < firstDay);
      const priced = receipts.map(({ receiptId, quantity, cost }, place) => {
        const { price } = toPriced({ cost, quantity, isReviewed: false });
        const isSame = (one: Fraction) => one.top * price.bottom === price.top * one.bottom;
        const isReviewed = this.#reviews.some((review) => review.itemId === itemId && review.receiptId === receiptId && isSame(review.price));
        return { price, quantity: fraction(quantity), isReviewed: isReviewed || place === beginning };
      });
      const rise = exactRise(priced);
      const [first, last] = [rise && receipts[rise.first], receipts.at(-1)];
      if (!rise || !first || !last) return [];
      return [{ ...rise, item: this.shop.itemOf(itemId), since: new Date(first.at).toISOString(), receipts: receipts.length - rise.first, lastReceiptId: last.receiptId, isExact: priced.every(({ price }) => endsSoon(price)) }];
    });
  }

  /** The largest money first, of the same money by name. */
  #rises(today: string): ExpectedRise[] {
    return this.#openRises(today).toSorted((one, other) => Number(isMore(other.extraCost, one.extraCost)) - Number(isMore(one.extraCost, other.extraCost)) || (one.item.name < other.item.name ? -1 : 1));
  }

  #venue(): { readonly id: string; readonly name: string } | undefined {
    const { trade, warehouse } = this.shop;
    const [id = '', name = ''] = query(trade.container, `select v.id, v.name from rms.warehouses w join rms.venues v on v.id = w.venue_id where w.id = '${warehouse.id}'`).split('|');
    return id === '' ? undefined : { id, name };
  }

  #place() {
    return { warehouseId: this.shop.warehouse.id, warehouseName: this.shop.warehouse.name, venueName: this.#venue()?.name ?? null };
  }

  #expectedRises(today: string): (Omit<ShownRise, keyof Prices> & Prices)[] {
    const place = this.#place();
    return this.#rises(today).map((rise) => ({
      ...place,
      stockItemId: rise.item.id,
      name: rise.item.name,
      unit: rise.item.unit,
      earlierPrice: shownPriceOf(rise.earlierPrice),
      price: shownPriceOf(rise.price),
      extraCost: moneyOf(rise.extraCost, rise),
      percent: riseInPercent(rise),
      since: rise.since,
      receipts: rise.receipts,
      lastReceiptId: rise.lastReceiptId,
      supplierName: this.#suppliers.get(rise.lastReceiptId) ?? null,
    }));
  }

  #expectedBelowZero(): Omit<ShownBelowZero, 'since'>[] {
    const place = this.#place();
    const rows = Object.entries(this.shop.exact().stock as Record<string, { readonly quantity: string }>).filter(([, { quantity }]) => quantity.startsWith('-'));
    return rows.map(([id, { quantity }]) => {
      const { name, unit, kind } = this.shop.itemOf(id);
      return { ...place, stockItemId: id, name, unit, kind, quantity };
    }).toSorted((one, other) => (one.name < other.name ? -1 : 1));
  }

  #expectedUnknown(today: string): ShownUnknownDishes[] {
    const firstDay = dayAfter(today, 1 - SHOWN_DAYS_TO_DEAL_WITH);
    const { shifts } = this.shop.exact();
    const sold = this.shop.tillShifts
      .filter(({ accountingDay }) => accountingDay >= firstDay)
      .flatMap(({ number, accountingDay }) => (shifts.get(number)?.dishes ?? []).filter(({ problem }) => problem === 'unmatched').map((dish) => ({ ...dish, accountingDay })));
    if (sold.length === 0) return [];
    const sum = (own: readonly { readonly sum: string }[]) => sumOf(own.map((one) => fraction(one.sum)));
    const dishes = [...Map.groupBy(sold, ({ dishCode, dishName }) => JSON.stringify([dishCode, dishName])).values()].map((own) => ({
      dishCode: own[0]?.dishCode ?? '',
      dishName: own[0]?.dishName ?? '',
      quantity: allDigits(sumOf(own.map(({ quantity }) => fraction(quantity)))),
      sum: allDigits(sum(own)),
    }));
    const { isUnknown, point } = this.shop;
    const venue = isUnknown ? undefined : this.#venue();
    return [
      {
        pointOfSaleName: isUnknown ? null : point.name,
        venueId: venue?.id ?? null,
        venueName: venue?.name ?? null,
        dishes: dishes.toSorted((one, other) => Number(isMore(fraction(other.sum), fraction(one.sum))) - Number(isMore(fraction(one.sum), fraction(other.sum)))),
        sum: allDigits(sum(sold)),
        lastDay: sold.map(({ accountingDay }) => accountingDay).toSorted().at(-1) ?? '',
      },
    ];
  }

  /** What RMS says about this shop, in its order. The shared system holds rows of other scenarios too. */
  async shown(): Promise<{ readonly priceRises: readonly ShownRise[]; readonly belowZero: readonly ShownBelowZero[]; readonly unknownDishes: readonly ShownUnknownDishes[] }> {
    const { priceRises, belowZero, unknownDishes } = await this.api.toDealWith();
    const isHere = ({ warehouseId }: { readonly warehouseId: string }) => warehouseId === this.shop.warehouse.id;
    const isOfTill = ({ pointOfSaleName, dishes }: ShownUnknownDishes) => pointOfSaleName === this.shop.point.name || dishes.some(({ dishCode }) => this.#strangers.has(dishCode));
    return { priceRises: priceRises.filter(isHere), belowZero: belowZero.filter(isHere), unknownDishes: unknownDishes.filter(isOfTill) };
  }

  /** The only rise of the item, as RMS shows it. */
  async shownRise(item: Pick<Named, 'id' | 'name'>): Promise<ShownRise> {
    const own = (await this.shown()).priceRises.filter(({ stockItemId }) => stockItemId === item.id);
    const [first] = own;
    if (!first || own.length > 1) throw new Error(`Expected one rise of "${item.name}", got ${JSON.stringify(own)}`);
    return first;
  }

  /** Every field of everything that RMS says about this shop. Since when something is below zero it may leave open. */
  async check(message: string): Promise<void> {
    const today = await this.today();
    const [rises, expectedRises] = [this.#rises(today), this.#expectedRises(today)];
    const compare = async () => {
      const { priceRises, belowZero, unknownDishes } = await this.shown();
      const comparable = priceRises.map((shown) => {
        const exact = rises.find(({ item }) => item.id === shown.stockItemId);
        if (!exact) return shown;
        return { ...shown, earlierPrice: plainAmount(shown.earlierPrice), price: plainAmount(shown.price), extraCost: moneyOf(fraction(shown.extraCost), exact) };
      });
      return { priceRises: comparable, belowZero: belowZero.map(({ since: _since, ...row }) => row), unknownDishes };
    };
    const expected = { priceRises: expectedRises, belowZero: this.#expectedBelowZero(), unknownDishes: this.#expectedUnknown(today) };
    // Documents count at once. What the till has sold and a new match are noticed a little later.
    if (this.shop.tillShifts.length === 0) expect(await compare(), message).toEqual(expected);
    else await expect.poll(compare, { message, timeout: NOTICED_TIMEOUT_MS }).toEqual(expected);
  }

  /** Nothing of this shop is in the answer. */
  async expectNothing(message: string): Promise<void> {
    await this.check(message);
    expect(await this.shown(), message).toEqual({ priceRises: [], belowZero: [], unknownDishes: [] });
  }

  /** Somebody has reviewed these rises. */
  rememberReview(rises: readonly Pick<ReviewedRise, 'stockItemId' | 'lastReceiptId'>[]): void {
    for (const { stockItemId, lastReceiptId } of rises) {
      const receipt = this.shop.receipts.find(({ receiptId, itemId }) => receiptId === lastReceiptId && itemId === stockItemId);
      if (!receipt) throw new Error('Only a rise with a receipt can be reviewed');
      this.#reviews.push({ itemId: stockItemId, receiptId: lastReceiptId, price: divide(fraction(receipt.cost), fraction(receipt.quantity)) });
    }
  }

  /** Reviews what is open of these items, or everything here. Returns what was sent. */
  async review(items?: readonly Named[], user?: User): Promise<RiseReviewBody> {
    const author = user ?? (await this.shop.trade.stock.user());
    const wanted = items && new Set(items.map(({ id }) => id));
    const chosen = (await this.shown()).priceRises.filter(({ stockItemId }) => wanted?.has(stockItemId) ?? true);
    const body = riseReviewOf(chosen);
    const answer = await this.api.send(body, author);
    if (answer.status !== 201) throw new Error(`The review was not recorded, ${answerText(answer)}`);
    expect(answer.body, 'the answer to a review').toEqual({ id: body.id });
    this.rememberReview(chosen);
    return body;
  }

  /** The till sells this dish from now on under a dish of RMS. */
  match(dish: TillDish, ours: Named): void {
    query(this.shop.trade.container, `insert into rms.dish_matches (till_dish_code, dish_id) values ('${dish.code}', '${ours.id}')`);
    this.shop.knows([{ id: ours.id, name: ours.name, code: dish.code, price: '0' }]);
  }
}

export interface ToDealWithFixtures {
  readonly toDealWith: ToDealWithApi;
  /** What there is to deal with at a shop of its own. */
  readonly desk: Desk;
}

export const test = base.extend<ToDealWithFixtures>({
  toDealWith: async ({ trade }, use) => {
    await use(new ToDealWithApi(trade.stock.api));
  },
  // Near midnight a day could end in the middle of a scenario, and the fixture `morning` waits for the next one.
  desk: async ({ shop, morning: _morning }, use) => {
    await use(new Desk(shop));
  },
});
