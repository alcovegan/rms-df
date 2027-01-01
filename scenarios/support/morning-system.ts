import { randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

import { expect } from '@playwright/test';

import { addCopyOfRow, query } from './database.js';
import { allDigits, type Cause, type DayInput, divide, exactDay, type ExactDay, exactGroup, type ExactGroup, type Fraction, foodCostOf, fraction, type GroupPart, kopecks, minus, sumOf, type TakenAmount, times } from './exact-morning.js';
import { dayAfter, type Ingredient, LONG_AGO, take } from './kitchen-api.js';
import type { Checkout } from './checkout.js';
import { connectTill } from './exchange.js';
import { answerText, Kitchen } from './kitchen-system.js';
import { type ChartDay, type DayDish, type Figures, type MissingItem, type Morning, MorningApi, type MorningVenue, type ShownCause, type ShownSale, SHOWN_DAYS, targetOf, type UnknownCost, type VenueDay } from './morning-api.js';
import { addRows } from './old-database.js';
import { type ExpectedDelivery, type ExpectedSale, Shop, type ShopOptions, test as base, Trade, type TradeDish } from './sales-system.js';
import type { DishProblem, ShiftDetails } from './sales-api.js';
import type { Named, StockItem } from './stock-api.js';
import { OLGA, SERVER_CLOCK_OFFSET_MS, StockSystem } from './stock-system.js';
import { findFreePorts, startSystem } from './system.js';
import { momentOf, plainAmount, tillTime } from './training-shifts.js';
import type { TrainingReceipt, TrainingShift } from './training-till.js';
import { waitFor } from './waiting.js';
import { prepareSessions } from './sessions.js';

export { expect } from '@playwright/test';

const PIZZA_BRAND = 'Лукошко Пицца';
const LOAD_TIMEOUT_MS = 45_000;
/** Near midnight yesterday could become the day before in the middle of a scenario. */
const LEAST_BEFORE_MIDNIGHT_MS = 5 * 60_000;
const DAY_MS = 24 * 3_600_000;
const MINUTE_MS = 60_000;
/** A price is compared with the one of so many days before. */
export const DAYS_OF_COMPARISON = 28;

/** Neither a day nor a month may end in the middle of a scenario: whoever comes shortly before that waits for the next day. */
export async function waitPastMidnight(): Promise<void> {
  const left = DAY_MS - (Date.parse(`${tillTime()}Z`) % DAY_MS);
  if (left < LEAST_BEFORE_MIDNIGHT_MS) await sleep(left + 2_000);
}

/** The `minutes` of a shop for a local time of the till, exact to the millisecond. */
export function minutesTo(shop: Shop, localTime: string): number {
  const minutes = (Date.parse(shop.iso(0)) - momentOf(localTime)) / MINUTE_MS;
  if (Date.parse(shop.iso(minutes)) !== momentOf(localTime)) throw new Error(`${localTime} cannot be told in minutes`);
  return minutes;
}

export function firstMomentOf(day: string): number {
  return momentOf(`${day}T00:00:00`);
}

interface Planned {
  readonly percent: string;
  readonly validFrom: string;
}

export interface ExpectedVenueDay {
  readonly target: string | null;
  readonly figures: Figures;
  readonly exact: ExactDay | null;
  /** With names, rounded to kopecks. */
  readonly causes: readonly { readonly stockItemId: string; readonly name: string; readonly contribution: string }[];
  readonly unknownCosts: readonly UnknownCost[];
}

const NO_FIGURES = { revenue: null, cost: null, foodCost: null, revenueWithoutCost: null, overspend: null, deviation: null } as const;

function digitsOrNull(amount: Fraction | null): string | null {
  return amount === null ? null : allDigits(amount);
}

function figuresOf({ revenue, cost, foodCost, revenueWithoutCost, overspend, deviation }: Omit<ExactGroup, 'target'>) {
  return { revenue: allDigits(revenue), cost: digitsOrNull(cost), foodCost, revenueWithoutCost: allDigits(revenueWithoutCost), overspend: digitsOrNull(overspend), deviation };
}

function withoutCauses({ causes: _causes, ...day }: ExactDay): Omit<ExactGroup, 'target'> {
  return day;
}

export interface VenueOptions {
  readonly existing?: Named;
  readonly name?: string;
}

/**
 * A venue that no other scenario knows, with warehouses and tills of its own: in the running system and once more in
 * fractions. `check` compares every figure of `/api/morning` and of the day of the venue, all 28 days of the chart included.
 */
export class Venue implements Named {
  readonly id: string;
  readonly name: string;
  readonly trade: Trade;
  readonly api: MorningApi;
  readonly shops: Shop[] = [];
  /** In the order of recording. */
  readonly #targets: Planned[] = [];

  /** One that is there already, or a new one with a name that nobody else has. */
  constructor(trade: Trade, { existing, name = `Заведение ${randomBytes(4).toString('hex')} на пробу` }: VenueOptions = {}) {
    this.trade = trade;
    this.id = existing?.id ?? randomUUID();
    this.name = existing?.name ?? name;
    this.api = new MorningApi(trade.stock.api);
    if (existing) return;
    addCopyOfRow(trade.container, 'rms.venues', this);
    const brand = query(trade.container, `select id from rms.brands where name = '${PIZZA_BRAND}'`);
    addRows(trade.container, 'rms.venue_brands', [{ venue_id: this.id, brand_id: brand, starts_on: LONG_AGO }]);
  }

  /** One more warehouse with a till of its own. */
  shop(options: ShopOptions = {}): Shop {
    const shop = new Shop(this.trade, options);
    query(this.trade.container, `update rms.warehouses set venue_id = '${this.id}' where id = '${shop.warehouse.id}'`);
    this.shops.push(shop);
    return shop;
  }

  /** The owner sets the target, and it holds from yesterday on. */
  async plan(percent: string): Promise<void> {
    const answer = await this.api.sendTarget(targetOf(this, percent), await this.trade.stock.user(OLGA));
    if (answer.status !== 201) throw new Error(`The target was not recorded, ${answerText(answer)}`);
    this.remembersPlan(percent, String((answer.body as Record<string, unknown>)['validFrom']));
  }

  /** The scenario or a page has recorded it. */
  remembersPlan(percent: string, validFrom: string): void {
    this.#targets.push({ percent: plainAmount(percent), validFrom });
  }

  /** As if the owner had set it on an earlier day. */
  planSince(percent: string, validFrom: string): void {
    const author = query(this.trade.container, `select id from rms.users where name = '${OLGA}'`);
    addRows(this.trade.container, 'rms.food_cost_targets', [{ id: randomUUID(), venue_id: this.id, percent, valid_from: validFrom, author_id: author }]);
    this.remembersPlan(percent, validFrom);
  }

  /** The latest that has begun by that day, of two with one first day the later one. Before all of them the first one counts. */
  targetOn(day: string): string | null {
    const inOrder = this.#targets.toSorted((one, other) => (one.validFrom < other.validFrom ? -1 : Number(one.validFrom > other.validFrom)));
    const first = inOrder.findLast(({ validFrom }) => validFrom === inOrder[0]?.validFrom);
    return (inOrder.findLast(({ validFrom }) => validFrom <= day) ?? first)?.percent ?? null;
  }

  /**
   * Puts shifts into the till and waits until RMS has them with their costs. RMS asks about the last week by itself, so it is
   * told to ask about earlier shifts once more.
   */
  async sell(shop: Shop, ...shifts: readonly TrainingShift[]): Promise<readonly ShiftDetails[]> {
    await shop.put(...shifts);
    return this.settle(shop);
  }

  /** Waits for the shifts of the shop as the till has them now. The list of the API is too short for old ones. */
  async settle(shop: Shop): Promise<readonly ShiftDetails[]> {
    const { container, api } = this.trade;
    return Promise.all(
      shop.tillShifts.map(async (shift) => {
        const total = allDigits(sumOf(shift.receipts.flatMap(({ lines }) => lines.map(({ sum }) => fraction(sum)))));
        let last: ShiftDetails | undefined;
        return waitFor(`shift ${shift.number} is loaded and has its costs`, LOAD_TIMEOUT_MS, async () => {
          const id = query(container, `select shift_id from rms.shift_versions where number = ${shift.number} limit 1`);
          if (id === '') {
            // A visit that is going on may take the order for its own and forget it, so once is not enough.
            query(container, `update rms.till_exchange set asks_again_since = now() - interval '56 days'`);
            return undefined;
          }
          last = await api.details(id);
          const isLoaded = last.total === total && last.receiptCount === shift.receipts.length && (last.closedAt === null) === (shift.closedAt === null) && last.accountingDay === (shift.receipts.length === 0 ? last.accountingDay : shift.accountingDay);
          return isLoaded && last.costing.state === 'calculated' ? last : undefined;
        }).catch((error: unknown) => {
          throw new Error(`Shift ${shift.number} never came: ${JSON.stringify(last)}`, { cause: error });
        });
      }),
    );
  }

  /** A shift from nine in the morning until half past eleven in the evening of an accounting day. */
  dayShift(shop: Shop, day: string, receipts: readonly TrainingReceipt[], changes: Partial<TrainingShift> = {}): TrainingShift {
    return shop.shift(receipts, { accountingDay: day, openedAt: `${day}T09:00:00`, closedAt: `${day}T23:30:00`, ...changes });
  }

  shiftsOn(day: string): readonly TrainingShift[] {
    return this.shops.flatMap((shop) => shop.tillShifts.filter(({ accountingDay }) => accountingDay === day));
  }

  /** The sales of the day by the shop, exact. */
  #salesOn(day: string): readonly (readonly [Shop, readonly ExpectedSale[]])[] {
    return this.shops.map((shop) => {
      const numbers = new Set(shop.tillShifts.filter(({ accountingDay }) => accountingDay === day).map(({ number }) => number));
      return [shop, shop.exact().sales.filter(({ shift }) => numbers.has(shift))] as const;
    });
  }

  /** What the day has sold and taken, ready to be calculated. */
  inputOf(day: string): DayInput {
    const cut = firstMomentOf(dayAfter(day, 1 - DAYS_OF_COMPARISON));
    const byShop = this.#salesOn(day);
    const items = byShop.flatMap(([shop, sales]): TakenAmount[] => {
      const prices = shop.pricesBefore(cut);
      const taken = Map.groupBy(sales.flatMap((sale) => (sale.cost === null ? [] : sale.taken)), ({ item }) => item);
      return [...taken].map(([item, own]) => ({
        item,
        quantity: allDigits(sumOf(own.map(({ quantity }) => fraction(quantity)))),
        cost: allDigits(sumOf(own.map(({ cost }) => fraction(cost)))),
        earlierPrice: prices.get(item) ?? null,
      }));
    });
    return { target: this.targetOn(day), sales: byShop.flatMap(([, sales]) => sales.map(({ sum, cost }) => ({ revenue: sum, cost }))), items };
  }

  #itemOf(id: string): StockItem & { readonly kind: string } {
    for (const shop of this.shops) {
      try {
        return shop.itemOf(id);
      } catch {
        // Another shop of the venue knows it.
      }
    }
    throw new Error(`The venue does not know the item ${id}`);
  }

  #revenueOn(day: string): string | null {
    const shifts = this.shiftsOn(day);
    return shifts.length === 0 ? null : allDigits(sumOf(shifts.flatMap(({ receipts }) => receipts.flatMap(({ lines }) => lines.map(({ sum }) => fraction(sum))))));
  }

  expected(day: string): ExpectedVenueDay {
    const shifts = this.shiftsOn(day);
    const target = this.targetOn(day);
    const counts = {
      state: 'calculated',
      shiftCount: shifts.length,
      openShiftCount: shifts.filter(({ closedAt }) => closedAt === null).length,
      receiptCount: shifts.reduce((sum, { receipts }) => sum + receipts.length, 0),
      comparedRevenue: this.#revenueOn(dayAfter(day, -7)),
    } as const;
    if (shifts.length === 0) return { target, figures: { ...counts, ...NO_FIGURES }, exact: null, causes: [], unknownCosts: [] };
    const exact = exactDay(this.inputOf(day));
    const unknown = this.#salesOn(day).flatMap(([shop, sales]) => {
      const rows = [...shop.exact().shifts.values()].flatMap(({ dishes }) => dishes);
      return sales.flatMap(({ cost, sum, dishCode, dishName, missing }) => {
        if (cost !== null) return [];
        const problem: DishProblem = rows.find((row) => row.dishCode === dishCode && row.dishName === dishName && row.problem !== null)?.problem ?? 'no_price_yet';
        const lacking = problem !== 'no_price_yet' ? [] : missing.map((id): MissingItem => ({ stockItemId: id, name: this.#itemOf(id).name, warehouseName: shop.warehouse.name }));
        return [{ problem, sum, dishName, lacking }];
      });
    });
    return {
      target,
      figures: { ...counts, ...figuresOf(withoutCauses(exact)) },
      exact,
      causes: exact.causes.map(({ item, contribution }: Cause) => ({ stockItemId: item, name: this.#itemOf(item).name, contribution: kopecks(contribution) })),
      unknownCosts: [...Map.groupBy(unknown, ({ problem }) => problem)].map(([problem, own]) => ({
        problem,
        revenue: allDigits(sumOf(own.map(({ sum }) => fraction(sum)))),
        dishNames: [...new Set(own.map(({ dishName }) => dishName))].toSorted(),
        missing: [...new Map(own.flatMap(({ lacking }) => lacking).map((one) => [`${one.warehouseName} ${one.stockItemId}`, one])).values()],
      })),
    };
  }

  /** The point of the chart for the day. */
  chartDay(day: string): ChartDay {
    const { target, figures } = this.expected(day);
    const { state, revenue, foodCost, revenueWithoutCost, overspend } = figures;
    return { day, state, revenue, foodCost, revenueWithoutCost, overspend, target };
  }

  expectedDishes(day: string): DayDish[] {
    const target = this.targetOn(day);
    const numbers = new Set(this.shiftsOn(day).map(({ number }) => number));
    const rows = this.shops.flatMap((shop) => [...shop.exact().shifts].flatMap(([number, { dishes }]) => (numbers.has(number) ? dishes : [])));
    return [...Map.groupBy(rows, ({ dishCode, dishName }) => JSON.stringify([dishCode, dishName])).values()].map((own): DayDish => {
      const [first] = own;
      if (!first) throw new Error('A group has a row');
      const sum = sumOf(own.map((row) => fraction(row.sum)));
      const costs = own.map(({ cost }) => cost);
      const cost = costs.includes(null) ? null : sumOf(costs.map((one) => fraction(String(one))));
      const planned = target === null ? null : divide(times(sum, fraction(target)), fraction('100'));
      return {
        dishCode: first.dishCode,
        dishName: first.dishName,
        dish: first.dish,
        quantity: allDigits(sumOf(own.map((row) => fraction(row.quantity)))),
        sum: allDigits(sum),
        cost: digitsOrNull(cost),
        foodCost: foodCostOf(cost, sum),
        problem: own.find(({ problem }) => problem !== null)?.problem ?? null,
        overspend: cost === null || planned === null ? null : allDigits(minus(cost, planned)),
      };
    });
  }

  expectedSales(day: string, dish: Pick<TradeDish, 'code' | 'name'>): Omit<ShownSale, 'shiftId'>[] {
    const own = this.#salesOn(day).flatMap(([, sales]) => sales).filter(({ dishCode, dishName }) => dishCode === dish.code && dishName === dish.name);
    return own
      .toSorted((one, other) => other.at - one.at)
      .map(({ shift, at, receiptNumbers, quantity, sum, cost }) => ({ shiftNumber: shift, soldAt: new Date(at).toISOString(), receiptNumbers, quantity, sum, cost }));
  }

  /** What has brought the item into the warehouse until its last sale of the day, the newest first. */
  expectedDocuments(shop: Shop, day: string, item: Named): readonly ExpectedDelivery[] {
    const sales = this.#salesOn(day).find(([one]) => one === shop)?.[1] ?? [];
    const last = Math.max(...sales.filter(({ taken }) => taken.some((one) => one.item === item.id)).map(({ at }) => at));
    return shop.broughtBy(item.id).filter(({ at }) => at <= last).toReversed();
  }

  async shown(): Promise<MorningVenue> {
    return venueOf(await this.api.morning(), this);
  }

  /** Every figure of yesterday, on both addresses, and every day of the chart. */
  async check(message: string): Promise<void> {
    for (const shop of this.shops) await this.settle(shop);
    const morning = await this.api.morning();
    const { day } = morning;
    const shown = venueOf(morning, this);
    const expected = this.expected(day);
    expect(morning.comparedDay, `${message}: the same weekday a week before`).toBe(dayAfter(day, -7));
    expect(shown.target, `${message}: the target`).toBe(expected.target);
    expect(shown.hasEarlierTarget, `${message}: whether a target begins before yesterday`).toBe(this.#targets.some(({ validFrom }) => validFrom < day));
    expect(figuresIn(shown), `${message}: the venue`).toEqual(expected.figures);
    expectCauses(shown.causes, expected.causes, message);
    expect(byProblem(shown.unknownCosts), `${message}: what has no cost`).toEqual(byProblem(expected.unknownCosts));
    expect(shown.days, `${message}: the chart`).toEqual(Array.from({ length: SHOWN_DAYS }, (_day, index) => this.chartDay(dayAfter(day, index + 1 - SHOWN_DAYS))));
    await this.checkDay(message, day);
  }

  /** The page of one day of the venue: figures, shifts, dishes and what was taken. */
  async checkDay(message: string, day: string): Promise<VenueDay> {
    const shown = await this.api.venueDay(this.id, day);
    const expected = this.expected(day);
    const what = `${message}, ${day}`;
    expect([shown.venue, shown.day, shown.target], what).toEqual([{ id: this.id, name: this.name }, day, expected.target]);
    expect(figuresIn(shown), `${what}: the day of the venue`).toEqual(expected.figures);
    expectCauses(shown.causes, expected.causes, what);
    // Two that were opened at the same moment may stand in any order.
    const openings = new Map(this.shiftsOn(day).map(({ number, openedAt }) => [number, openedAt] as const));
    expect(new Set(shown.shifts.map(({ number }) => number)), `${what}: the shifts`).toEqual(new Set(openings.keys()));
    expect(shown.shifts.map(({ number }) => openings.get(number)), `${what}: in the order of opening`).toEqual([...openings.values()].toSorted());
    const byCode = (dishes: readonly DayDish[]) => dishes.toSorted((one, other) => (`${one.dishCode} ${one.dishName}` < `${other.dishCode} ${other.dishName}` ? -1 : 1));
    expect(byCode(shown.dishes), `${what}: the dishes`).toEqual(byCode(this.expectedDishes(day)));
    // Only what sales with a known cost have taken, so the items add up to the cost of the day.
    const { items } = this.inputOf(day);
    const taken = [...Map.groupBy(items, ({ item }) => item)].map(([item, own]) => ({
      stockItemId: item,
      quantity: allDigits(sumOf(own.map(({ quantity }) => fraction(quantity)))),
      cost: allDigits(sumOf(own.map(({ cost }) => fraction(cost)))),
    }));
    const byId = <T extends { readonly stockItemId: string }>(all: readonly T[]) => all.toSorted((one, other) => (one.stockItemId < other.stockItemId ? -1 : 1));
    expect(byId(shown.items.map(({ stockItemId, quantity, cost }) => ({ stockItemId, quantity, cost }))), `${what}: what was taken`).toEqual(byId(taken));
    return shown;
  }
}

export function venueOf({ venues }: Morning, venue: Pick<Named, 'id'>): MorningVenue {
  const found = venues.find(({ id }) => id === venue.id);
  if (!found) throw new Error(`The morning does not know the venue ${venue.id}`);
  return found;
}

/** The figures alone, whatever else there is beside them. */
export function figuresIn(source: Figures): Figures {
  const { state, shiftCount, openShiftCount, receiptCount, revenue, comparedRevenue, cost, foodCost, revenueWithoutCost, overspend, deviation } = source;
  return { state, shiftCount, openShiftCount, receiptCount, revenue, comparedRevenue, cost, foodCost, revenueWithoutCost, overspend, deviation };
}

function byProblem(all: readonly UnknownCost[]): object[] {
  const byWarehouse = (one: MissingItem, other: MissingItem) => (`${one.warehouseName} ${one.name}` < `${other.warehouseName} ${other.name}` ? -1 : 1);
  return all.map(({ problem, revenue, dishNames, missing = [] }) => ({ problem, revenue, dishNames: dishNames.toSorted(), missing: missing.toSorted(byWarehouse) })).toSorted((one, other) => (one.problem < other.problem ? -1 : 1));
}

/** Nobody has said to how many places a contribution is told, so it is compared in kopecks. */
export function inShownKopecks(amount: string): string {
  return kopecks(fraction(amount));
}

export function expectCauses(shown: readonly ShownCause[], expected: ExpectedVenueDay['causes'], message: string): void {
  expect(shown.map(({ stockItemId, name, contribution }) => ({ stockItemId, name, contribution: inShownKopecks(contribution) })), `${message}: the causes`).toEqual(expected);
}

/** All venues together, from the same numbers as each of them. */
export function expectedGroup(venues: readonly Venue[], day: string): Figures & { readonly target: string | null } {
  const all = venues.map((venue) => venue.expected(day));
  const parts = all.map(({ target, exact }): GroupPart => ({ target, day: exact }));
  const exact = exactGroup(parts);
  const count = (name: 'shiftCount' | 'openShiftCount' | 'receiptCount') => all.reduce((sum, { figures }) => sum + figures[name], 0);
  const compared = all.flatMap(({ figures }) => figures.comparedRevenue ?? []);
  return {
    state: 'calculated',
    shiftCount: count('shiftCount'),
    openShiftCount: count('openShiftCount'),
    receiptCount: count('receiptCount'),
    comparedRevenue: compared.length === 0 ? null : allDigits(sumOf(compared.map(fraction))),
    ...(exact === null ? NO_FIGURES : figuresOf(exact)),
    target: exact?.target ?? null,
  };
}

export interface CaesarOfVenue {
  readonly shop: Shop;
  readonly chicken: StockItem;
  readonly sauce: StockItem;
  readonly dish: TradeDish;
  /** The ids of the opening balance and of the receipt of 9.5 kg at 360. */
  readonly opening: string;
  readonly delivery: string;
}

interface CaesarOptions {
  /** Local time of the opening balance. */
  readonly openedAt: string;
  /** All ten portions at once. The money of every sale has ten decimal places, so the last digit of the sum is another one. */
  readonly isOneReceipt?: boolean;
}

/** Hours of the accounting day at which the ten receipts of S3 are paid. */
export const TEN_RECEIPTS = Array.from({ length: 10 }, (_receipt, index) => `${10 + index}:15:00`);

/**
 * S1 and S2 before the shift, and S3 in it: chicken 5 kg at 340 and 9.5 kg at 360, sauce 2 kg for 600, and ten portions at
 * 450 on the accounting day, usually on ten receipts.
 */
export async function sellCaesar(venue: Venue, day: string, { openedAt, isOneReceipt = false }: CaesarOptions): Promise<CaesarOfVenue> {
  const shop = venue.shop();
  const [chicken, sauce] = [await shop.goods(), await shop.preparation()];
  const dish = await shop.dish([take(chicken, '0.15'), take(sauce, '0.03')]);
  const opening = await shop.open([[chicken, '5', '340'], [sauce, '2', '300']], minutesTo(shop, openedAt));
  const delivery = await shop.receive([[chicken, '9.5', '360']], minutesTo(shop, `${dayAfter(day, -1)}T14:05:00`));
  const receipts = isOneReceipt ? [shop.receipt(minutesTo(shop, `${day}T13:00:00`), shop.line(dish, '10'))] : tenPortions(shop, day, dish);
  await venue.sell(shop, venue.dayShift(shop, day, receipts));
  return { shop, chicken, sauce, dish, opening, delivery };
}

export function tenPortions(shop: Shop, day: string, dish: TradeDish): TrainingReceipt[] {
  return TEN_RECEIPTS.map((time) => shop.receipt(minutesTo(shop, `${day}T${time}`), shop.line(dish, '1')));
}

/** One item, one dish of so much of it, and an opening balance long before anything that is compared. */
export async function simpleShop(venue: Venue, day: string, { price = '100', portion = '1', dishPrice = '450' } = {}): Promise<{ readonly shop: Shop; readonly item: StockItem; readonly dish: TradeDish }> {
  const shop = venue.shop();
  const item = await shop.goods();
  const dish = await shop.dish([take(item, portion)], { price: dishPrice });
  await shop.open([[item, '1000', price]], minutesTo(shop, `${dayAfter(day, -60)}T10:00:00`));
  return { shop, item, dish };
}

export function ingredientsOf(...all: readonly (readonly [Named, string])[]): Ingredient[] {
  return all.map(([item, quantity]) => take(item, quantity));
}

/**
 * A system that nobody else uses, without a group and without a shift: only there the figures of the whole group belong to
 * the scenario. The caller destroys it.
 */
export async function startOwnSystem(checkout: Checkout): Promise<StockSystem> {
  const ports = await findFreePorts();
  const system = await startSystem({
    directory: checkout.directory,
    ports,
    nodeClockOffsetMs: SERVER_CLOCK_OFFSET_MS,
    environment: { TILL_POLL_SECONDS: '1', TILL_RETRY_SECONDS: '2', TRAINING_TILL_SHIFTS: 'none', TZ: 'America/New_York' },
  });
  return new StockSystem(system, connectTill(ports, checkout.directory), {});
}

export async function createGroup({ system, till }: StockSystem): Promise<void> {
  const { exitCode, output } = await system.runCommand('group:create', 'M');
  expect(exitCode, output).toBe(0);
  await prepareSessions(system.ports.server);
  await till.configure({ licensePlaces: 3 });
}

export function tradeOf(stock: StockSystem): Trade {
  return new Trade(new Kitchen(stock));
}

export interface MorningFixtures {
  readonly morning: MorningApi;
  /** A venue of its own for the scenario, without a warehouse yet. */
  readonly venue: Venue;
  /** Yesterday as the server tells it. */
  readonly day: string;
}

export const test = base.extend<MorningFixtures>({
  morning: async ({ trade }, use, testInfo) => {
    testInfo.setTimeout(testInfo.timeout + LEAST_BEFORE_MIDNIGHT_MS);
    await waitPastMidnight();
    testInfo.setTimeout(testInfo.timeout - LEAST_BEFORE_MIDNIGHT_MS);
    await use(new MorningApi(trade.stock.api));
  },
  venue: async ({ trade, morning: _morning }, use) => {
    await use(new Venue(trade));
  },
  day: async ({ morning }, use) => {
    await use((await morning.morning()).day);
  },
});
