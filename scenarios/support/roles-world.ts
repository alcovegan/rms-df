import { randomUUID } from 'node:crypto';

import { expect } from '@playwright/test';

import { Access } from './access.js';
import { query } from './database.js';
import { cookingOf, dayAfter, recipeOf, take, type RecipeBody } from './kitchen-api.js';
import { answerText } from './kitchen-system.js';
import { MorningApi } from './morning-api.js';
import { minutesTo, simpleShop, tradeOf, Venue, waitPastMidnight } from './morning-system.js';
import { addRows } from './old-database.js';
import { orderLine, orderOf, priceOf, PurchasesApi } from './purchases-api.js';
import { forCities, forVenues, hireWithRole, type Member, type Named } from './roles.js';
import { Shop, type TradeDish } from './sales-system.js';
import { documentLine, documentOf, type StockItem } from './stock-api.js';
import { counted, countOf, CountsApi } from './stock-counts-api.js';
import type { StockSystem } from './stock-system.js';
import { newId, ownName } from './structure-api.js';
import { Founder } from './structure-system.js';
import { strangeDish } from './to-deal-with-system.js';

/**
 * Two cities that no other scenario knows, in the shared system: two venues in the first and one in the second, each with a
 * warehouse, a till shift, money, a count, an order and receipts. The names and the sums are unmistakable, so that a single
 * one of them in the answer to somebody else is a leak.
 */
export interface Site {
  readonly city: Named;
  readonly brand: Named;
  readonly venue: Named;
  /** With the till: everything is recorded here. */
  readonly warehouse: Named;
  /** The warehouse that the venue was opened with. */
  readonly office: Named;
  readonly item: StockItem;
  readonly dish: TradeDish;
  readonly receiptId: string;
  /** A later and dearer receipt. */
  readonly riseId: string;
  readonly shiftId: string;
  readonly countId: string;
  readonly orderId: string;
  /** The agreed price of the goods of this site, by which it was ordered. */
  readonly agreedPriceId: string;
  readonly revenue: string;
  readonly cost: string;
  /** What the goods have cost, and what the later receipt asked. */
  readonly price: string;
  readonly rise: string;
  /** Sold some days before, and RMS does not know the dish: the till has told its name. */
  readonly strange: string;
}

export interface World {
  /** Yesterday. */
  readonly day: string;
  readonly a1: Site;
  readonly a2: Site;
  readonly b1: Site;
  /** A warehouse of the whole group, without a venue. */
  readonly central: Named & { readonly receiptId: string; readonly price: string };
  /** A shift of a till that RMS does not know, so of no venue. */
  readonly lone: { readonly shiftId: string; readonly revenue: string };
  readonly supplier: Named;
  readonly recipe: RecipeBody;
  /** Manager of the first venue. */
  readonly manager: Member;
  /** Of the first city. */
  readonly buyer: Member;
  readonly purchaser: Member;
  readonly chef: Member;
  /** Manager of the venue of the second city. */
  readonly stranger: Member;
}

interface Money {
  readonly price: string;
  readonly dishPrice: string;
  readonly revenue: string;
  readonly cost: string;
  readonly rise: string;
}

/** Three portions of one item each are sold. */
const MONEY: Readonly<Record<'a1' | 'a2' | 'b1', Money>> = {
  a1: { price: '213.41', dishPrice: '1009.07', revenue: '3027.21', cost: '640.23', rise: '517.43' },
  a2: { price: '317.19', dishPrice: '2011.03', revenue: '6033.09', cost: '951.57', rise: '719.47' },
  b1: { price: '911.73', dishPrice: '7013.17', revenue: '21039.51', cost: '2735.19', rise: '1367.57' },
};
const ORDER_PRICE = '641.29';
/** Three portions again: dishes and their prices are common to the group, so no price of one may be a secret. */
const LONE = { dishPrice: '1469.81', revenue: '4409.43' };
const CENTRAL_PRICE = '523.79';

export async function buildWorld(stock: StockSystem): Promise<World> {
  await waitPastMidnight();
  const founder = new Founder(stock);
  const trade = tradeOf(stock);
  const purchases = new PurchasesApi(stock.api);
  const day = (await new MorningApi(stock.api).morning()).day;
  const pizzaBrand = query(stock.container, `select id from rms.brands where name = 'Лукошко Пицца'`);
  const olga = await stock.user('Ольга Соколова');
  const supplier = { id: newId(), name: ownName('Поставщик') };
  addRows(stock.container, 'rms.suppliers', [supplier]);

  const siteIn = async (city: Named, money: Money): Promise<Site> => {
    const brand = await founder.brand();
    const body = await founder.venue({ cityId: city.id, brandIds: [pizzaBrand, brand.id] });
    const venue = new Venue(trade, { existing: body });
    const { shop, item, dish } = await simpleShop(venue, day, { price: money.price, dishPrice: money.dishPrice });
    const receiptId = await shop.receive([[item, '11.5', money.price]], minutesTo(shop, `${dayAfter(day, -1)}T14:05:00`));
    const sold = shop.receipt(minutesTo(shop, `${day}T13:00:00`), shop.line(dish, '3'));
    const [shift] = await venue.sell(shop, venue.dayShift(shop, day, [sold]));
    if (!shift) throw new Error('The shift has not come');
    // Not yesterday: the sums of that day stay as they are.
    const [strange, earlier] = [strangeDish('Гость из кассы'), dayAfter(day, -3)];
    await venue.sell(shop, venue.dayShift(shop, earlier, [shop.receipt(minutesTo(shop, `${earlier}T13:00:00`), shop.line({ ...strange, id: '', price: '17' }, '1'))]));
    await venue.plan('20');
    const riseId = await shop.receive([[item, '11.5', money.rise]], 30);
    const count = countOf(shop.warehouse, [counted(item, '900')]);
    const countAnswer = await new CountsApi(stock.api).send(count, olga);
    expect(countAnswer.status, answerText(countAnswer)).toBe(201);
    const price = priceOf(supplier, item, ORDER_PRICE);
    const priced = await purchases.sendPrice(price, olga);
    expect(priced.status, answerText(priced)).toBe(201);
    const order = orderOf(supplier, shop.warehouse, [orderLine('7', price)]);
    const ordered = await purchases.sendOrder(order, olga);
    expect(ordered.status, answerText(ordered)).toBe(201);
    return {
      city,
      brand: { id: brand.id, name: brand.name },
      venue: { id: body.id, name: body.name },
      warehouse: shop.warehouse,
      office: { id: body.warehouse.id, name: body.warehouse.name },
      item,
      dish,
      receiptId,
      riseId,
      shiftId: shift.id,
      countId: count.id,
      orderId: order.id,
      agreedPriceId: price.id,
      revenue: money.revenue,
      cost: money.cost,
      price: money.price,
      rise: money.rise,
      strange: strange.name,
    };
  };

  const [cityA, cityB] = [await founder.city(), await founder.city()];
  const a1 = await siteIn(cityA, MONEY.a1);
  const a2 = await siteIn(cityA, MONEY.a2);
  const b1 = await siteIn(cityB, MONEY.b1);

  const common = await founder.warehouseBody(null);
  await founder.add('warehouse', common);
  const delivery = documentOf(common, [documentLine(a1.item, '3', CENTRAL_PRICE)]);
  await stock.record('goods_receipt', delivery);

  const lone = new Shop(trade, { isUnknown: true });
  const unknown = lone.bareDish({ price: LONE.dishPrice });
  const shift = lone.shift([lone.receipt(minutesTo(lone, `${day}T14:00:00`), lone.line(unknown, '3'))], { accountingDay: day, openedAt: `${day}T09:00:00`, closedAt: `${day}T23:00:00` });
  await lone.put(shift);
  const loaded = await lone.costsOf(shift.number);

  const preparation = await trade.kitchen.preparation();
  const recipe = recipeOf(preparation, '1', [take(a1.item, '0.1')]);
  await trade.kitchen.record(recipe);
  // One cooking in the first venue, so that its warehouse has every kind of document.
  const cooked = await trade.kitchen.api.sendCooking(cookingOf(a1.warehouse, recipe, '1'), olga);
  expect(cooked.status, answerText(cooked)).toBe(201);

  const access = new Access(stock.system);
  const hire = (role: Parameters<typeof hireWithRole>[1], first: string) => hireWithRole(access, role, `${first} ${randomUUID().slice(0, 8)} Городская`);
  return {
    day,
    a1,
    a2,
    b1,
    central: { id: common.id, name: common.name, receiptId: delivery.id, price: CENTRAL_PRICE },
    lone: { shiftId: loaded.id, revenue: LONE.revenue },
    supplier,
    recipe,
    manager: await hire(forVenues('manager', a1.venue), 'Мария'),
    buyer: await hire(forCities('buyer', cityA), 'Борис'),
    purchaser: await hire(forCities('purchasing_manager', cityA), 'Пелагея'),
    chef: await hire(forCities('chef', cityA), 'Шура'),
    stranger: await hire(forVenues('manager', b1.venue), 'Чеслав'),
  };
}

/** Everything that tells about a site and belongs to nobody else. Goods, dishes and agreed prices are common to the group. */
export function secretsOf({ brand, venue, warehouse, office, receiptId, riseId, shiftId, countId, orderId, revenue, cost, price, rise, strange }: Site): readonly string[] {
  return [brand.id, brand.name, venue.id, venue.name, warehouse.id, warehouse.name, office.id, office.name, receiptId, riseId, shiftId, countId, orderId, revenue, cost, price, rise, strange];
}

/** And about its city, for who has no venue in it. */
export function secretsOfCity({ city }: Site): readonly string[] {
  return [city.id, city.name];
}

/** What there is only for the whole group. */
export function secretsOfGroup({ central, lone }: World): readonly string[] {
  return [central.id, central.name, central.receiptId, central.price, lone.shiftId, lone.revenue];
}

/** Every address that shows something of venues: the lists, and those of the site by their ids. */
export function addressesOf(site: Site, day: string): readonly string[] {
  return [
    '/api/session',
    '/api/morning',
    '/api/to-deal-with',
    '/api/shifts',
    '/api/shortages',
    '/api/purchase-orders',
    '/api/off-agreement-receipts',
    '/api/warehouses',
    '/api/audit-log',
    '/api/users',
    '/api/suppliers',
    '/api/stock-items',
    '/api/dishes',
    '/api/preparations',
    ...addressesById(site, day),
  ];
}

export function addressesById({ venue, shiftId, warehouse, office, receiptId, countId, orderId, dish }: Site, day: string): readonly string[] {
  const sales = new URLSearchParams({ dishName: dish.name, dishCode: dish.code }).toString();
  return [
    `/api/venues/${venue.id}/days/${day}`,
    `/api/venues/${venue.id}/days/${day}/sales?${sales}`,
    `/api/shifts/${shiftId}`,
    `/api/warehouses/${warehouse.id}/stock`,
    `/api/warehouses/${warehouse.id}/count-sheet`,
    `/api/warehouses/${warehouse.id}/counted-items`,
    `/api/warehouses/${office.id}/stock`,
    `/api/documents/${receiptId}`,
    `/api/documents/${countId}`,
    `/api/stock-counts/${countId}`,
    `/api/purchase-orders/${orderId}`,
  ];
}
