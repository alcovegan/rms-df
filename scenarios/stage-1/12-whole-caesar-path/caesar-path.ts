import { setTimeout as sleep } from 'node:timers/promises';

import { type BrowserContextOptions, expect, type Locator, type Page, test } from '@playwright/test';

import { MOSCOW, shownMoment } from '../../support/arrival-pages.js';
import type { Block } from '../../support/app-page.js';
import type { Checkout } from '../../support/checkout.js';
import { CountPages, shownFound, shownShortage } from '../../support/count-pages.js';
import { databaseClock } from '../../support/database.js';
import { type ExactCountDocument, type ExactDocument, exactWarehouse } from '../../support/exact-stock.js';
import { named, PREPARATION } from '../../support/kitchen-pages.js';
import { FOR_SAUCE, SAUCE } from '../../support/kitchen-system.js';
import { MorningApi, type MorningVenue } from '../../support/morning-api.js';
import { LOOK, NOT_FOR_PEOPLE, OVERSPENT, SET_TARGET, shownDeviation, shownFormula, shownKopecks, shownTarget } from '../../support/morning-pages.js';
import { createGroup, startOwnSystem, waitPastMidnight } from '../../support/morning-system.js';
import { expectNotReloaded, markAsLoadedOnce } from '../../support/open-page.js';
import { PageLine } from '../../support/page-line.js';
import { PurchasePages, RECEIVED, shownDearer, shownInTotal, shownLess, shownPrice, SUPPLIER, WAITING } from '../../support/purchase-pages.js';
import { PurchasesApi } from '../../support/purchases-api.js';
import { measureWidth, PHONE_WIDTH } from '../../support/readability.js';
import { SalesApi } from '../../support/sales-api.js';
import { PARTIAL, SalesPages, shownCost, shownFoodCost, shownOwnCost, shownSum } from '../../support/sales-pages.js';
import { CAESAR, PIZZA_WAREHOUSE } from '../../support/sales-system.js';
import { shownDay, wholeNumber } from '../../support/shifts-page.js';
import { ShortagesApi } from '../../support/shortages-api.js';
import { NEVER_COUNTED, NOT_IN_OVERSPEND, REASONS, sentencesOfBoth, ShortagesPages } from '../../support/shortages-pages.js';
import { PAGE_UPDATE_TIMEOUT_MS } from '../../support/status-page.js';
import type { Named, StockItem } from '../../support/stock-api.js';
import { ITEM, shownAverage, shownChange, shownMoney, shownQuantity, WAREHOUSE, WHO } from '../../support/stock-pages.js';
import { ANNA, CHICKEN, OLGA, PETR, type StockSystem } from '../../support/stock-system.js';
import { newShiftNumber, plainAmount } from '../../support/training-shifts.js';
import type { TrainingShift } from '../../support/training-till.js';

/** Whose hands hold the browser. The clock on the wall is that of the till. */
export const PHONE = { viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true, timezoneId: MOSCOW } as const satisfies BrowserContextOptions;
export const COMPUTER = { viewport: { width: 1440, height: 900 }, timezoneId: MOSCOW } as const satisfies BrowserContextOptions;

const VENUE = 'Пицца на Речной';
/** Has no price for chicken yet, so the order can only take the one that a person agrees on here. */
const CHICKEN_SUPPLIER = 'Продукты оптом';
const PORTIONS = 10;
const SECOND_MS = 1_000;
const TILL_OFFSET_MS = 3 * 3_600_000;
/** RMS asks the till every second, the page asks RMS every few seconds, and the costs are calculated in between. */
const FROM_TILL_TIMEOUT_MS = PAGE_UPDATE_TIMEOUT_MS + 15_000;
/** 34.655… + 282.4827… */
const BOTH_ADDED = /317,1[34]/;
/** Not a mistake of RMS: Docker changes the network of the machine, see `open-page.ts`. */
const NETWORK_CHANGED = 'net::ERR_NETWORK_CHANGED';

/** The figures of S5, all digits. On ten receipts the cost is ten times 52.9655172414 and ten times 9. */
const S5 = {
  state: 'calculated',
  shiftCount: 1,
  openShiftCount: 0,
  receiptCount: PORTIONS,
  revenue: '4500',
  cost: '619.655172414',
  foodCost: '13.8',
  revenueWithoutCost: '0',
  target: '13',
  overspend: '34.655172414',
  deviation: '0.8',
} as const;

/** A system of its own with group M, and nothing in it that was not there after `pnpm group:create M`. */
export async function startWithGroup(checkout: Checkout): Promise<StockSystem> {
  await waitPastMidnight();
  const stock = await startOwnSystem(checkout);
  try {
    await createGroup(stock);
    return stock;
  } catch (error) {
    stock.system.destroy();
    throw error;
  }
}

/** Mistakes that the page tells only to a programmer. */
export class ConsoleWatch {
  readonly #errors: string[] = [];

  constructor(page: Page) {
    page.on('pageerror', ({ message }) => this.#errors.push(message));
    page.on('console', (message) => {
      if (message.type() === 'error' && !message.text().includes(NETWORK_CHANGED)) this.#errors.push(message.text());
    });
  }

  expectSilence(): void {
    expect(this.#errors, 'errors in the console of the browser').toEqual([]);
  }
}

/** Of the full page, for the report. Nothing on it sticks out of the window. */
export async function takePicture(page: Page, name: string): Promise<void> {
  await test.info().attach(name, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
  const { viewportWidth, contentWidth, cutTexts } = await measureWidth(page);
  expect.soft(contentWidth, `${name}: no horizontal scroll`).toBeLessThanOrEqual(viewportWidth);
  expect.soft(cutTexts, `${name}: no text outside of the window`).toEqual([]);
}

/**
 * The whole path of the Caesar: one page, one database, one step after the other. Whatever a person does in RMS is done with
 * the page. The till is another program, so its sales come from its own address. RMS is only read apart from that.
 *
 * `#history` is what has happened in the warehouse, written down here by hand. After every step all digits of the stock are
 * compared with it.
 */
export class CaesarPath {
  readonly page: Page;
  readonly line: PageLine;
  readonly stock: StockSystem;
  readonly #name: string;
  readonly #console: ConsoleWatch;
  readonly #purchases: PurchasePages;
  readonly #sales: SalesPages;
  readonly #count: CountPages;
  readonly #morning: ShortagesPages;
  readonly #warehouse: Named;
  readonly #items: ReadonlyMap<string, StockItem>;
  readonly #history: (ExactDocument | ExactCountDocument)[] = [];
  /** What the bright card has said before anybody counted. */
  #brightBefore = '';

  private constructor(page: Page, line: PageLine, stock: StockSystem, name: string, warehouse: Named, items: readonly StockItem[]) {
    this.page = page;
    this.line = line;
    this.stock = stock;
    this.#name = name;
    this.#warehouse = warehouse;
    this.#items = new Map(items.map((item) => [item.name, item]));
    this.#console = new ConsoleWatch(page);
    const { webUrl } = stock.system;
    this.#purchases = new PurchasePages(page, webUrl);
    this.#sales = new SalesPages(page, webUrl);
    this.#count = new CountPages(page, webUrl);
    this.#morning = new ShortagesPages(page, webUrl);
  }

  /** `name` stands in the names of the pictures. */
  static async begin(page: Page, stock: StockSystem, name: string): Promise<CaesarPath> {
    const line = new PageLine(page);
    await line.connect();
    const warehouse = (await stock.api.warehouses()).find((one) => one.name === PIZZA_WAREHOUSE);
    if (!warehouse) throw new Error('Group M has the warehouse of the pizza venue');
    return new CaesarPath(page, line, stock, name, warehouse, await stock.api.stockItems());
  }

  /** 1. What there is before anything else: 5 kg of chicken at 340, and the ingredients of 2 kg of sauce for 600. */
  async openingStock(): Promise<void> {
    const pages = this.#purchases;
    await this.#morning.openMorning();
    await pages.goTo('stock');
    await pages.choose(WAREHOUSE, PIZZA_WAREHOUSE);
    await pages.startDocument('stock/opening');
    await pages.choose(WHO, ANNA);
    await pages.fillLine({ item: CHICKEN, quantity: '5', price: '340' });
    for (const [index, { name, quantity, price }] of FOR_SAUCE.entries()) {
      await pages.addLine();
      await pages.fillLine({ item: name, quantity: quantity.replace('.', ','), price }, index + 1);
    }
    await this.#press(pages.mainButton);
    await expect.poll(() => this.stock.api.stock(this.#warehouse)).toHaveLength(FOR_SAUCE.length + 1);
    const opened = [{ name: CHICKEN, quantity: '5', price: '340' }, ...FOR_SAUCE];
    this.#history.push({ kind: 'stocktake', lines: opened.map(({ name, quantity, price }) => ({ item: this.#item(name).id, quantity, price })) });

    await pages.goTo('stock');
    await pages.waitForBlock([new RegExp(CHICKEN), shownQuantity('5'), shownAverage('340.00'), shownMoney('1700')]);
    for (const { name, quantity } of FOR_SAUCE) await pages.waitForBlock([new RegExp(name), shownQuantity(quantity, this.#item(name).unit)]);
    await this.#endStep('1 opening stock');
  }

  /** 2. The owner agrees on 350 for a kilogram, the manager orders 10 kg, and the stock stays what it was. */
  async agreeAndOrder(): Promise<void> {
    const pages = this.#purchases;
    await pages.goToPurchases();
    await pages.start('purchases/price');
    await pages.choose(WHO, OLGA);
    await pages.choose(SUPPLIER, CHICKEN_SUPPLIER);
    await pages.choose(ITEM, CHICKEN);
    await pages.price().fill('350');
    await this.#press(pages.mainButton);
    await pages.expectText(/записан|сохранен|сохранён/i);
    await this.#picture('2 agreed price');

    await pages.goToPurchases();
    await pages.start('purchases/order');
    expect(await pages.chosen(WAREHOUSE), 'the warehouse of «Склад» is suggested').toContain(PIZZA_WAREHOUSE);
    await pages.choose(WHO, ANNA);
    await pages.choose(WAREHOUSE, PIZZA_WAREHOUSE);
    await pages.choose(SUPPLIER, CHICKEN_SUPPLIER);
    await pages.choose(ITEM, CHICKEN);
    await pages.expectText(shownPrice('350'));
    await pages.quantity().fill('10');
    await pages.expectText(shownMoney('3500'));
    await this.#press(pages.mainButton);
    await pages.expectText(/не отправля|передайте|позвоните|сообщите/i);

    await pages.goToPurchases();
    await pages.waitForBlock([new RegExp(CHICKEN_SUPPLIER), new RegExp(CHICKEN), shownQuantity('10'), shownPrice('350')]);
    await pages.expectPart(new RegExp(CHICKEN_SUPPLIER), WAITING);
    expect(await this.#onlyOrder()).toMatchObject({ state: 'waiting', userName: ANNA, lines: [{ quantity: '10', agreedPrice: '350' }] });
    await this.#endStep('2 order');
  }

  /** 3, S1. 9.5 kg have come at 360: 0.5 kg less and 10 roubles dearer than ordered, and the stock is 14.5 kg at 353.10. */
  async receive(): Promise<void> {
    const pages = this.#purchases;
    await pages.signIn(PETR);
    await pages.receiveOrder({ id: '', name: CHICKEN_SUPPLIER });
    await pages.choose(WHO, PETR);
    await pages.quantity().fill('9,5');
    await pages.price().fill('360');
    await this.#press(pages.mainButton);
    await pages.expectText(shownChange('5', { quantity: '14.5', cost: '5120', averagePrice: '353.10' }));
    for (const words of [shownLess('0.5'), shownDearer('10'), shownInTotal('95')]) await pages.expectText(words);
    await this.#picture('3 receipt');
    this.#history.push({ kind: 'goods_receipt', lines: [{ item: this.#item(CHICKEN).id, quantity: '9.5', price: '360' }] });

    await pages.goToPurchases();
    await pages.waitForBlock([new RegExp(CHICKEN_SUPPLIER), new RegExp(CHICKEN), shownLess('0.5'), shownDearer('10'), shownInTotal('95')]);
    await pages.expectPart(new RegExp(CHICKEN_SUPPLIER), RECEIVED);
    await this.#picture('3 purchases');
    expect(await this.#onlyOrder()).toMatchObject({ overpaid: '95', lines: [{ received: '9.5', quantityDifference: '-0.5', prices: [{ priceDifference: '10' }] }] });

    await pages.goTo('stock');
    await pages.waitForBlock([new RegExp(CHICKEN), shownQuantity('14.5'), shownAverage('353.10'), shownMoney('5120')]);
    await this.#endStep('3 stock');
  }

  /** 4, S2. 2 kg of sauce at 300 a kilogram, and nothing is left of what went into it. */
  async cook(): Promise<void> {
    const pages = this.#purchases;
    await this.#press(pages.action(/^приготовить/i).first());
    await expect(pages.heading('stock/cooking')).toBeVisible();
    await pages.choose(WHO, PETR);
    await pages.choose(PREPARATION, SAUCE);
    await pages.made.fill('2');
    for (const { name, quantity } of FOR_SAUCE) await pages.expectNeed(this.#item(name), quantity, quantity);
    await this.#press(pages.mainButton);
    await pages.waitForBlock([named({ name: SAUCE }), shownQuantity('2'), shownAverage('300.00')]);
    await this.#picture('4 sauce');
    this.#history.push({
      kind: 'cooking',
      item: this.#item(SAUCE).id,
      quantity: '2',
      recipe: { output: '2', ingredients: FOR_SAUCE.map(({ name, quantity }) => ({ item: this.#item(name).id, quantity })) },
    });

    await pages.goTo('stock');
    await pages.waitForBlock([named({ name: SAUCE }), shownQuantity('2'), shownAverage('300.00'), shownMoney('600')]);
    for (const { name } of FOR_SAUCE) await pages.waitForBlock([new RegExp(name), shownQuantity('0', this.#item(name).unit)]);
    await pages.waitForBlock([new RegExp(CHICKEN), shownQuantity('14.5'), shownAverage('353.10')]);
    await this.#endStep('4 stock');
  }

  /** 5, S3. The till sells ten portions one after the other and closes the shift, and the open page fills in by itself. */
  async sell(): Promise<void> {
    const pages = this.#sales;
    await this.#goTo('Смены');
    await markAsLoadedOnce(this.page);
    const { number } = await this.#sellAtTill();
    await pages.waitForBlock([/закрыта/i, shownSum('4500'), /себестоимость/i, shownCost('619.66'), /фудкост/i, shownFoodCost('13.8'), wholeNumber(number)], FROM_TILL_TIMEOUT_MS);
    const shift = await new SalesApi(this.stock.api).waitForCosts(number, ({ closedAt }) => closedAt !== null);
    expect(shift).toMatchObject({ receiptCount: PORTIONS, total: '4500', costing: { cost: S5.cost, foodCost: S5.foodCost, revenueWithoutCost: '0' } });
    await pages.expectNoText(PARTIAL);
    await expectNotReloaded(this.page);
    await this.#picture('5 shifts');

    await this.#press(pages.shiftLink(shift.id));
    await expect(pages.shiftHeading(number)).toBeVisible();
    await pages.waitForBlock([named(CAESAR), wholeNumber(PORTIONS), shownSum('4500'), shownOwnCost('619.66'), shownFoodCost('13.8')]);
    await pages.waitForBlock([new RegExp(CHICKEN), shownQuantity('1.5'), shownOwnCost('529.66')]);
    await pages.waitForBlock([named({ name: SAUCE }), shownQuantity('0.3'), shownOwnCost('90')]);
    await this.#picture('5 the shift');

    await pages.goTo('stock');
    await pages.waitForBlock([new RegExp(CHICKEN), shownQuantity('13'), shownAverage('353.10')]);
    await pages.waitForBlock([named({ name: SAUCE }), shownQuantity('1.7'), shownAverage('300.00')]);
    await this.#endStep('5 stock');
  }

  /** 6, S5. The owner sets 13 %, sees that yesterday has cost 34.66 more, and gets from there to the sales and to the receipt. */
  async lookInTheMorning(): Promise<void> {
    const pages = this.#morning;
    await this.#goToMorning();
    await pages.expectText(shownFoodCost('13.8'));
    await pages.signIn(OLGA);
    await this.#press(pages.action(SET_TARGET).first());
    await pages.choose(WHO, OLGA);
    await pages.target.fill('13');
    await this.#press(this.#count.mainButton);

    await expect(this.page).toHaveURL(this.stock.system.webUrl);
    this.#brightBefore = await this.#readOverspend();
    await pages.expectText(NEVER_COUNTED);
    await pages.expectNoText(NOT_FOR_PEOPLE);
    await this.#picture('6 morning');
    const { day, venue } = await this.#askMorning();
    expect(venue).toMatchObject(S5);

    await this.#press(pages.action(LOOK).first());
    await expect(this.page).toHaveURL(`${this.stock.system.webUrl}venues/${venue.id}/${day}`);
    await pages.expectHeading(new RegExp(VENUE));
    await pages.expectText(shownFormula('619.655', '13', '4500', '34.655'));
    await pages.waitForBlock([named(CAESAR), wholeNumber(PORTIONS), shownSum('4500'), shownOwnCost('619.66'), shownKopecks('34.655')]);
    await this.#expectTenSales();
    await this.#expectReceiptOfStep3(venue.id, day);
    await this.#endStep('6 the day of the venue');
  }

  /** 7, S59. 12.2 kg are counted instead of 13. The morning shows what is missing beside the same overspend. */
  async count(): Promise<void> {
    const [pages, morning] = [this.#count, this.#morning];
    const { venue: before } = await this.#askMorning();
    await pages.goTo('stock');
    await pages.startCount();
    await pages.begin(ANNA, this.#warehouse, this.#item(CHICKEN));
    await pages.field(this.#item(CHICKEN)).fill('12,2');
    await this.#picture('7 count');
    await this.#press(pages.mainButton);
    await pages.waitForBlock([new RegExp(CHICKEN), shownQuantity('12.2'), shownQuantity('13'), shownShortage('0.8', '282.48')]);
    await this.#picture('7 result');
    this.#history.push({ kind: 'stock_count', lines: [{ item: this.#item(CHICKEN).id, quantity: '12.2' }] });

    await this.#goToMorning();
    await morning.expectText(shownFound('282.48'));
    expect(await this.#readOverspend(), 'the overspend, word for word as before').toBe(this.#brightBefore);
    const { text } = await morning.card();
    for (const wanted of [new RegExp(CHICKEN), shownQuantity('0.8'), shownFound('282.48'), NOT_IN_OVERSPEND]) expect(text).toMatch(wanted);
    const everything = await morning.everything();
    expect(everything, 'two losses are never added').not.toMatch(BOTH_ADDED);
    expect(everything).not.toMatch(REASONS);
    expect(sentencesOfBoth(everything, shownKopecks('34.655'), shownFound('282.48')), 'one loss as the reason of the other').toEqual([]);
    expect((await this.#askMorning()).venue, 'all figures of the venue').toEqual(before);
    const [shortage] = exactWarehouse(this.#history).counts;
    const cost = shortage?.get(this.#item(CHICKEN).id)?.costDifference.replace('-', '');
    expect(await new ShortagesApi(this.stock.api).of(this.#warehouse)).toMatchObject({ cost, items: [{ name: CHICKEN, quantity: '0.8', cost }] });
    await this.#endStep('7 morning');
  }

  /** 8. Everything that a person has done, the last thing first, and nothing else. What the till has sold is no entry. */
  async readJournal(): Promise<void> {
    const pages = this.#purchases;
    const { day } = await this.#askMorning();
    const entries: readonly (readonly [action: string, userName: string, ...shown: RegExp[]])[] = [
      ['stock_count_recorded', ANNA, /инвентаризац/i, new RegExp(CHICKEN), shownQuantity('12.2'), /недостач/i, shownQuantity('0.8')],
      ['food_cost_target_recorded', OLGA, shownTarget('13'), new RegExp(VENUE), /действует с/i, shownDay(day)],
      ['cooking_recorded', PETR, /готов/i, named({ name: SAUCE }), shownQuantity('2'), shownQuantity('1.2', 'l')],
      ['goods_receipt_recorded', PETR, /при[её]м/i, new RegExp(CHICKEN_SUPPLIER), new RegExp(CHICKEN), shownQuantity('9.5'), shownPrice('360')],
      ['purchase_order_recorded', ANNA, /заказ/i, new RegExp(CHICKEN_SUPPLIER), new RegExp(CHICKEN), shownQuantity('10'), shownPrice('350')],
      ['agreed_price_recorded', OLGA, /договор/i, new RegExp(CHICKEN_SUPPLIER), new RegExp(CHICKEN), shownPrice('350')],
      ['stocktake_recorded', ANNA, /начальн[а-яё]+ остат/i, new RegExp(CHICKEN), shownQuantity('5'), shownPrice('340'), ...FOR_SAUCE.map(({ name }) => new RegExp(name))],
    ];
    const log = await this.stock.api.wholeAuditLog();
    expect(log.map(({ action, userName }) => [action, userName])).toEqual(entries.map(([action, userName]) => [action, userName]));

    await pages.goTo('journal');
    const blocks: Block[] = [];
    for (const [, userName, ...shown] of entries) blocks.push(await pages.waitForBlock([new RegExp(userName), /\d{1,2}:\d{2}/, ...shown]));
    for (const [index, block] of blocks.entries()) {
      const next = blocks[index + 1];
      if (next) expect(block.bottom, `«${block.text}» stands above «${next.text}»`).toBeLessThanOrEqual(next.top + 1);
    }
    await pages.expectNoText(NOT_FOR_PEOPLE);
    await this.#endStep('8 journal');
  }

  async walk(): Promise<void> {
    await this.openingStock();
    await this.agreeAndOrder();
    await this.receive();
    await this.cook();
    await this.sell();
    await this.lookInTheMorning();
    await this.count();
    await this.readJournal();
  }

  /** What the owner reads on the bright card and beside it, once it is there. Returns the words of the card. */
  async #readOverspend(): Promise<string> {
    const pages = this.#morning;
    await pages.waitForBlock([OVERSPENT, shownKopecks('34.655')], PAGE_UPDATE_TIMEOUT_MS);
    await pages.waitForBlock([/фудкост/i, shownFoodCost('13.8'), shownTarget('13'), shownDeviation('0.8')]);
    await pages.waitForBlock([/выручка/i, shownSum('4500')]);
    return pages.brightText();
  }

  async #expectTenSales(): Promise<void> {
    const pages = this.#morning;
    // 52.9655… + 9, and the dish itself costs ten times as much.
    const oneSale = new RegExp(shownOwnCost('61.97').source, 'g');
    await pages.reveal(oneSale);
    await expect.poll(async () => (await pages.text()).match(oneSale)?.length, 'sales of one portion').toBe(PORTIONS);
    const text = await pages.text();
    for (let receipt = 1; receipt <= PORTIONS; receipt += 1) expect(text).toMatch(new RegExp(`чек[^\\d]{0,3}${receipt}(?!\\d)`, 'i'));
  }

  async #expectReceiptOfStep3(venueId: string, day: string): Promise<void> {
    const pages = this.#morning;
    const receipt = this.line.sent.find(({ path }) => path === '/api/goods-receipts')?.body;
    const [id, happenedAt] = [String(receipt?.['id']), String(receipt?.['happenedAt'])];
    await pages.waitForBlock([new RegExp(CHICKEN), shownQuantity('1.5'), shownAverage('353.10'), shownOwnCost('529.66')]);
    await pages.reveal(shownQuantity('9.5'));
    const shown = await pages.waitForBlock([/при[её]мка/i, shownMoment(happenedAt), new RegExp(PETR), shownQuantity('9.5'), /(?<![\d,])360 ₽/]);
    expect(shown.text, 'the receipt alone').not.toMatch(/340 ₽/);
    await pages.waitForBlock([/начальный остаток/i, new RegExp(ANNA), shownQuantity('5'), /(?<![\d,])340 ₽/]);
    const { items } = await new MorningApi(this.stock.api).venueDay(venueId, day);
    const documents = items.find(({ name }) => name === CHICKEN)?.documents;
    expect(documents?.map(({ kind, userName }) => [kind, userName])).toEqual([['goods_receipt', PETR], ['stocktake', ANNA]]);
    expect(documents?.[0]).toMatchObject({ id, quantity: '9.5', price: '360' });
  }

  /**
   * The night is not waited for. The shift belongs to yesterday from its beginning, and the guests of its last hours pay now,
   * after midnight: that is the only thing here that is not as it is in life. RMS itself is not touched for that.
   */
  async #sellAtTill(): Promise<TrainingShift> {
    const { day } = await new MorningApi(this.stock.api).morning();
    const { till, container } = this.stock;
    const now = () => new Date(databaseClock(container) + TILL_OFFSET_MS).toISOString().slice(0, 19);
    // The till knows no parts of a second, and nothing may be sold before the sauce was made.
    await sleep(SECOND_MS);
    let shift: TrainingShift = { number: newShiftNumber(), accountingDay: day, openedAt: `${day}T09:00:00`, closedAt: null, receipts: [] };
    for (let number = 1; number <= PORTIONS; number += 1) {
      const line = { dishCode: CAESAR.code, dishName: CAESAR.name, quantity: '1', sum: '450' };
      shift = { ...shift, receipts: [...shift.receipts, { number, closedAt: now(), lines: [line] }] };
      await till.putShifts(shift);
      await sleep(SECOND_MS);
    }
    shift = { ...shift, closedAt: now() };
    await till.putShifts(shift);
    const ingredients = [{ item: this.#item(CHICKEN).id, quantity: '0.15' }, { item: this.#item(SAUCE).id, quantity: '0.03' }];
    this.#history.push(...shift.receipts.map((): ExactDocument => ({ kind: 'sale', quantity: '1', recipe: { output: '1', ingredients } })));
    return shift;
  }

  async #askMorning(): Promise<{ readonly day: string; readonly venue: MorningVenue }> {
    const { day, venues } = await new MorningApi(this.stock.api).morning();
    const venue = venues.find(({ name }) => name === VENUE);
    if (!venue) throw new Error(`The morning does not know «${VENUE}»`);
    return { day, venue };
  }

  async #onlyOrder(): Promise<object | undefined> {
    const orders = await new PurchasesApi(this.stock.api).orders();
    expect(orders, 'one order').toHaveLength(1);
    return orders[0];
  }

  #item(name: string): StockItem {
    const item = this.#items.get(name);
    if (!item) throw new Error(`Group M has «${name}»`);
    return item;
  }

  /** A finger or a mouse. */
  async #press(button: Locator): Promise<void> {
    const hasTouch = await this.page.evaluate(() => navigator.maxTouchPoints > 0);
    await (hasTouch ? button.tap() : button.click());
  }

  async #goTo(name: string): Promise<void> {
    await this.#press(this.page.getByRole('banner').getByRole('link', { name, exact: true }));
    await expect(this.page.getByRole('heading', { name, level: 1, exact: true })).toBeVisible();
  }

  async #goToMorning(): Promise<void> {
    await this.#press(this.page.getByRole('banner').getByRole('link', { name: 'Утро', exact: true }));
    await expect(this.page).toHaveURL(this.stock.system.webUrl);
    await this.#morning.expectHeading(/вчера/i);
  }

  #picture(what: string): Promise<void> {
    return takePicture(this.page, `${what}, ${this.#name}`);
  }

  /** The picture, every digit of the stock, and a silent console. */
  async #endStep(what: string): Promise<void> {
    await this.#picture(what);
    const rows = (await this.stock.api.stock(this.#warehouse)).map(({ stockItemId, quantity, cost, averagePrice }) => [stockItemId, { quantity, cost, averagePrice }]);
    const expected = [...exactWarehouse(this.#history).items].map(([id, { quantity, cost, averagePrice }]) => [id, { quantity, cost, averagePrice: averagePrice === null ? null : plainAmount(averagePrice) }]);
    expect(Object.fromEntries(rows), `${what}: the stock`).toEqual(Object.fromEntries(expected));
    this.#console.expectSilence();
  }
}
