import { cookingOf, dayAfter, recipeOf, take, type RecipeBody } from './kitchen-api.js';
import { answerText } from './kitchen-system.js';
import { MorningApi } from './morning-api.js';
import { minutesTo, simpleShop, tradeOf, Venue, waitPastMidnight } from './morning-system.js';
import { addRows } from './old-database.js';
import { orderLine, orderOf, priceOf, PurchasesApi } from './purchases-api.js';
import type { Named } from './roles.js';
import type { StockItem } from './stock-api.js';
import { counted, countOf, CountsApi } from './stock-counts-api.js';
import type { StockSystem } from './stock-system.js';
import { newId, ownName } from './structure-api.js';
import { Founder } from './structure-system.js';
import { strangeDish } from './to-deal-with-system.js';
import type { TradeDish } from './sales-system.js';

/**
 * Venues of the scenarios of ticket 20, in the shared system: two in one city and one in another, each with everything that
 * a page can show or lack. The first has a plan of food cost, the others have none. Every office warehouse stays empty.
 * The sums are not those of the world of ticket 19, which may live in the same system.
 */
export interface RoleSite {
  readonly city: Named;
  readonly venue: Named;
  /** With the till: everything is recorded here. */
  readonly warehouse: Named;
  /** The warehouse that the venue was opened with. Nothing is ever recorded there. */
  readonly office: Named;
  readonly item: StockItem;
  /** Counted as it was opened: recording it again changes nothing that a scenario compares. */
  readonly spare: StockItem;
  /** More of it was sold than there was: below zero. */
  readonly lacking: StockItem;
  readonly dish: TradeDish;
  /** Of `item`, some days ago. */
  readonly receiptId: string;
  /** A later and dearer receipt of `item`. */
  readonly riseId: string;
  readonly shiftId: string;
  readonly countId: string;
  readonly orderId: string;
  readonly agreedPriceId: string;
  readonly revenue: string;
  readonly cost: string;
  readonly price: string;
  readonly rise: string;
  /** A dish of the till that RMS does not know. */
  readonly strange: string;
}

export interface Sites {
  /** Yesterday. */
  readonly day: string;
  readonly x: RoleSite;
  /** In the city of `x`. */
  readonly y: RoleSite;
  /** In another city. */
  readonly z: RoleSite;
  readonly supplier: Named;
  readonly recipe: RecipeBody;
}

interface Money {
  readonly price: string;
  readonly dishPrice: string;
  readonly revenue: string;
  readonly cost: string;
  readonly rise: string;
}

/** Three portions of one item each are sold. */
const MONEY: Readonly<Record<'x' | 'y' | 'z', Money>> = {
  x: { price: '233.43', dishPrice: '1013.09', revenue: '3039.27', cost: '700.29', rise: '537.47' },
  y: { price: '337.21', dishPrice: '2017.07', revenue: '6051.21', cost: '1011.63', rise: '739.49' },
  z: { price: '931.77', dishPrice: '7019.19', revenue: '21057.57', cost: '2795.31', rise: '1381.59' },
};
const ORDER_PRICE = '647.31';

export async function buildSites(stock: StockSystem): Promise<Sites> {
  await waitPastMidnight();
  const founder = new Founder(stock);
  const trade = tradeOf(stock);
  const purchases = new PurchasesApi(stock.api);
  const day = (await new MorningApi(stock.api).morning()).day;
  const olga = await stock.user('Ольга Соколова');
  const supplier = { id: newId(), name: ownName('Поставщик') };
  addRows(stock.container, 'rms.suppliers', [supplier]);

  const siteIn = async (city: Named, money: Money, isPlanned: boolean): Promise<RoleSite> => {
    const body = await founder.venue({ cityId: city.id });
    const venue = new Venue(trade, { existing: body });
    const { shop, item, dish } = await simpleShop(venue, day, { price: money.price, dishPrice: money.dishPrice });
    const receiptId = await shop.receive([[item, '11.5', money.price]], minutesTo(shop, `${dayAfter(day, -1)}T14:05:00`));
    const [spare, lacking] = [await shop.goods(), await shop.goods()];
    // What was never counted is not written off, so there is one of `lacking`, and two are sold.
    await shop.open([[spare, '5', '100'], [lacking, '1', '100']], minutesTo(shop, `${dayAfter(day, -60)}T11:00:00`));
    const lackingDish = await shop.dish([take(lacking, '1')], { price: '19' });
    const sold = shop.receipt(minutesTo(shop, `${day}T13:00:00`), shop.line(dish, '3'));
    const [shift] = await venue.sell(shop, venue.dayShift(shop, day, [sold]));
    if (!shift) throw new Error('The shift has not come');
    // Not yesterday: the sums of that day stay as they are.
    const [strange, earlier] = [strangeDish('Гость из кассы'), dayAfter(day, -3)];
    const at = minutesTo(shop, `${earlier}T13:00:00`);
    await venue.sell(shop, venue.dayShift(shop, earlier, [shop.receipt(at, shop.line({ ...strange, id: '', price: '17' }, '1')), shop.receipt(at, shop.line(lackingDish, '2'))]));
    if (isPlanned) await venue.plan('20');
    const riseId = await shop.receive([[item, '11.5', money.rise]], 30);
    const count = countOf(shop.warehouse, [counted(item, '900')]);
    const countAnswer = await new CountsApi(stock.api).send(count, olga);
    expect201(countAnswer);
    const price = priceOf(supplier, item, ORDER_PRICE);
    expect201(await purchases.sendPrice(price, olga));
    const order = orderOf(supplier, shop.warehouse, [orderLine('7', price)]);
    expect201(await purchases.sendOrder(order, olga));
    return {
      city,
      venue: { id: body.id, name: body.name },
      warehouse: shop.warehouse,
      office: { id: body.warehouse.id, name: body.warehouse.name },
      item,
      spare,
      lacking,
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

  const [first, second] = [await founder.city(), await founder.city()];
  const x = await siteIn(first, MONEY.x, true);
  const y = await siteIn(first, MONEY.y, false);
  const z = await siteIn(second, MONEY.z, false);

  const preparation = await trade.kitchen.preparation();
  const recipe = recipeOf(preparation, '1', [take(x.item, '0.1')]);
  await trade.kitchen.record(recipe);
  expect201(await trade.kitchen.api.sendCooking(cookingOf(x.warehouse, recipe, '1'), olga));
  return { day, x, y, z, supplier, recipe };
}

function expect201(answer: Parameters<typeof answerText>[0]): void {
  if (answer.status !== 201) throw new Error(`The world was not recorded, ${answerText(answer)}`);
}

/** What tells about the money and the goings-on of a site, beyond what a buyer of it may read. */
export function moneyOf({ shiftId, countId, orderId, revenue, cost, strange }: RoleSite): readonly string[] {
  return [shiftId, countId, orderId, revenue, cost, strange];
}

/** Everything that tells about a site and belongs to nobody else. */
export function secretsOfSite(site: RoleSite): readonly string[] {
  const { venue, warehouse, office, receiptId, riseId, price, rise } = site;
  return [venue.id, venue.name, warehouse.id, warehouse.name, office.id, office.name, receiptId, riseId, price, rise, ...moneyOf(site)];
}
