import { expect } from '@playwright/test';

import { query } from './database.js';
import { exactShortages, type FoundLine } from './exact-shortages.js';
import { compareExact, exactSum } from './exact-stock.js';
import { answerText } from './kitchen-system.js';
import { test as base } from './morning-system.js';
import type { Shop } from './sales-system.js';
import { reviewOf, type ReviewBody, type ReviewedShortage, ShortagesApi, type ShownShortage, type WarehouseShortages } from './shortages-api.js';
import type { Named, User } from './stock-api.js';
import { type CountBody, counted, countOf, CountsApi } from './stock-counts-api.js';

export { expect } from '@playwright/test';

const HOUR_MINUTES = 60;

/** So many hours ago, as the `minutes` of a shop. */
export function hours(count: number): number {
  return count * HOUR_MINUTES;
}

interface Counted {
  readonly body: CountBody;
  readonly user: User;
}

/** One item of a review: every count of the run with the difference that somebody has looked at. */
interface Reviewed {
  readonly userName: string;
  readonly itemId: string;
  readonly quantity: string;
  readonly differences: ReadonlyMap<string, string>;
}

interface OpenShortage extends Omit<ShownShortage, 'reviewedBefore'> {
  readonly reviewedBefore: { readonly quantity: string; readonly userName: string } | null;
  readonly countIds: readonly string[];
}

/**
 * The counts of a shop and what somebody has said about them: in the running system and once more in fractions. `check`
 * compares everything that `/api/shortages` says about this warehouse.
 */
export class Shelf {
  readonly shop: Shop;
  readonly api: ShortagesApi;
  /** In the order of recording. */
  readonly #counts: Counted[] = [];
  readonly #reviews: Reviewed[] = [];

  constructor(shop: Shop) {
    this.shop = shop;
    this.api = new ShortagesApi(shop.trade.stock.api);
  }

  /** So many minutes ago or exactly at this moment. Returns the id of the count. */
  async count(lines: readonly (readonly [Named, string])[], when: number | string, user?: User, changes: Partial<CountBody> = {}): Promise<string> {
    const { trade, warehouse } = this.shop;
    const author = user ?? (await trade.stock.user());
    const happenedAt = typeof when === 'string' ? when : this.shop.iso(when);
    const body = countOf(warehouse, lines.map(([item, quantity]) => counted(item, quantity)), { happenedAt, ...changes });
    const answer = await new CountsApi(trade.stock.api).send(body, author);
    if (answer.status !== 201) throw new Error(`The count was not recorded, ${answerText(answer)}`);
    this.remember(body, author);
    return body.id;
  }

  /** The scenario or a page has recorded a count itself. */
  remember(body: CountBody, user: User): void {
    this.shop.rememberCount(body);
    this.#counts.push({ body, user });
  }

  #countsOf(itemId: string): readonly Counted[] {
    const own = this.#counts.filter(({ body }) => body.lines.some(({ stockItemId }) => stockItemId === itemId));
    return own.toSorted((one, other) => Date.parse(one.body.happenedAt) - Date.parse(other.body.happenedAt));
  }

  /** The last review that this count of the item was in. */
  #reviewOf(countId: string, itemId: string): Reviewed | undefined {
    return this.#reviews.findLast((review) => review.itemId === itemId && review.differences.has(countId));
  }

  #openOf(itemId: string): OpenShortage[] {
    const { counts } = this.shop.exact();
    const own = this.#countsOf(itemId);
    /** What was reviewed together opens together: as soon as one of the counts has found another quantity. */
    const holds = (review: Reviewed | undefined) => review !== undefined && [...review.differences].every(([countId, quantity]) => counts.get(countId)?.get(itemId)?.quantityDifference === quantity);
    const lines = own.map(({ body }): FoundLine => {
      const difference = counts.get(body.id)?.get(itemId);
      if (!difference) throw new Error('Every count has a difference');
      const { quantityDifference, costDifference } = difference;
      return { at: body.happenedAt, quantityDifference, costDifference, isReviewed: holds(this.#reviewOf(body.id, itemId)) };
    });
    const { name, unit, kind } = this.shop.itemOf(itemId);
    return exactShortages(lines).map(({ first, last, quantity, cost, previousSurplus, nextSurplus, nextLast }) => {
      const [lastCount, before, after] = [own[last], own[first - 1], nextLast === null ? undefined : own[nextLast]];
      const firstDocument = this.shop.broughtBy(itemId)[0];
      if (!lastCount || !firstDocument) throw new Error('What was counted has a document and a count');
      const countIds = own.slice(first, last + 1).map(({ body }) => body.id);
      const reviewed = this.#reviews.findLast((review) => review.itemId === itemId && countIds.some((id) => review.differences.has(id)));
      const beforeAt = before && new Date(before.body.happenedAt).toISOString();
      return {
        countId: lastCount.body.id,
        stockItemId: itemId,
        name,
        unit,
        kind,
        quantity,
        cost,
        countedAt: new Date(lastCount.body.happenedAt).toISOString(),
        userName: lastCount.user.name,
        since: beforeAt === undefined ? { at: new Date(firstDocument.at).toISOString(), isFirst: true } : { at: beforeAt, isFirst: false },
        previousSurplus: previousSurplus === null || beforeAt === undefined ? null : { quantity: previousSurplus, at: beforeAt },
        nextSurplus: nextSurplus === null || !after ? null : { quantity: nextSurplus, at: new Date(after.body.happenedAt).toISOString() },
        countsTogether: countIds.length,
        reviewedBefore: reviewed ? { quantity: reviewed.quantity, userName: reviewed.userName } : null,
        countIds,
      };
    });
  }

  /** What is open now, the largest money first. */
  open(): readonly OpenShortage[] {
    const items = new Set(this.#counts.flatMap(({ body }) => body.lines.map(({ stockItemId }) => stockItemId)));
    return [...items].flatMap((itemId) => this.#openOf(itemId)).toSorted((one, other) => compareExact(other.cost, one.cost) || (one.name < other.name ? -1 : 1));
  }

  /** The only open shortage of the item. */
  openOf(item: Named): OpenShortage {
    const own = this.open().filter(({ stockItemId }) => stockItemId === item.id);
    const [first] = own;
    if (!first || own.length > 1) throw new Error(`Expected one shortage of "${item.name}", there are ${own.length}`);
    return first;
  }

  /** Somebody has reviewed what is open of these items. */
  rememberReview(shortages: readonly Pick<ReviewedShortage, 'countId' | 'stockItemId'>[], userName: string): void {
    const { counts } = this.shop.exact();
    const open = this.open();
    const reviewed = shortages.map(({ countId, stockItemId }): Reviewed => {
      const one = open.find((shortage) => shortage.countId === countId && shortage.stockItemId === stockItemId);
      if (!one) throw new Error('Only what is open can be reviewed');
      const differences = one.countIds.map((id) => [id, counts.get(id)?.get(stockItemId)?.quantityDifference ?? ''] as const);
      return { userName, itemId: stockItemId, quantity: one.quantity, differences: new Map(differences) };
    });
    this.#reviews.push(...reviewed);
  }

  /** Reviews what is open of these items, or everything here. Returns what was sent. */
  async review(items?: readonly Named[], user?: User): Promise<ReviewBody> {
    const author = user ?? (await this.shop.trade.stock.user());
    const wanted = items && new Set(items.map(({ id }) => id));
    const chosen = this.open().filter(({ stockItemId }) => wanted?.has(stockItemId) ?? true);
    const body = reviewOf(chosen);
    const answer = await this.api.send(body, author);
    if (answer.status !== 201) throw new Error(`The review was not recorded, ${answerText(answer)}`);
    expect(answer.body, 'the answer to a review').toEqual({ id: body.id });
    this.rememberReview(chosen, author.name);
    return body;
  }

  /** Undefined: nothing is missing here. */
  expected(): (Omit<WarehouseShortages, 'items'> & { readonly items: readonly object[] }) | undefined {
    const items = this.open();
    if (items.length === 0) return undefined;
    const { container } = this.shop.trade;
    const { id, name } = this.shop.warehouse;
    const venueName = query(container, `select v.name from rms.warehouses w join rms.venues v on v.id = w.venue_id where w.id = '${id}'`);
    return {
      warehouseId: id,
      warehouseName: name,
      venueName: venueName === '' ? null : venueName,
      cost: exactSum(items.map(({ cost }) => cost)),
      items: items.map(({ countIds: _countIds, ...item }) => item),
    };
  }

  /** Everything that RMS says about this warehouse, in its order. When a review was recorded only the database knows. */
  async check(message: string): Promise<void> {
    const shown = await this.api.of(this.shop.warehouse);
    const withoutMoments = shown && {
      ...shown,
      items: shown.items.map(({ reviewedBefore, ...item }) => ({ ...item, reviewedBefore: reviewedBefore && { quantity: reviewedBefore.quantity, userName: reviewedBefore.userName } })),
    };
    expect(withoutMoments, message).toEqual(this.expected());
  }

  /** The only shortage of the item, as RMS shows it. */
  async shown(item: Named): Promise<ShownShortage> {
    const own = (await this.api.of(this.shop.warehouse))?.items.filter(({ stockItemId }) => stockItemId === item.id) ?? [];
    const [first] = own;
    if (!first || own.length > 1) throw new Error(`Expected one shortage of "${item.name}", got ${JSON.stringify(own)}`);
    return first;
  }

  /** Nothing of this warehouse is in the answer. */
  async expectNothing(message: string): Promise<void> {
    expect(await this.api.of(this.shop.warehouse), message).toBeUndefined();
    await this.check(message);
  }
}

export interface ShortagesFixtures {
  readonly shortages: ShortagesApi;
  /** The counts of a shop of its own. */
  readonly shelf: Shelf;
}

export const test = base.extend<ShortagesFixtures>({
  shortages: async ({ trade }, use) => {
    await use(new ShortagesApi(trade.stock.api));
  },
  shelf: async ({ shop }, use) => {
    await use(new Shelf(shop));
  },
});
