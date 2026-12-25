import { randomBytes, randomUUID } from 'node:crypto';

import { expect } from '@playwright/test';

import { type ExactComparison, compareExactly } from './exact-orders.js';
import type { ExactLine } from './exact-stock.js';
import { correctionOf } from './kitchen-api.js';
import { answerText, Kitchen, test as base } from './kitchen-system.js';
import { addRows } from './old-database.js';
import {
  type AgreedPriceBody,
  comparisonOf,
  type OrderBody,
  orderLine,
  orderOf,
  priceOf,
  PurchasesApi,
  type ReceiptBody,
  receiptFor,
  type ShownOrder,
} from './purchases-api.js';
import { documentLine, minutesAgo, type Named, type StockItem, type User } from './stock-api.js';
import type { StockSystem } from './stock-system.js';

export { expect } from '@playwright/test';

/** How the names of suppliers that scenarios add begin. */
export const SCENARIO_SUPPLIER = 'Поставка';

/** Group M brings them. No scenario agrees another price with them. */
export const FARM = 'Ферма „Приозёрская“';
export const WHOLESALE = 'Продукты оптом';

export type BoughtLine = readonly [item: Named, quantity: string, price: string];

function linesOf(bought: readonly BoughtLine[]) {
  return bought.map(([item, quantity, price]) => documentLine(item, quantity, price));
}

/** What scenarios of ticket 06 do with the running system. Every scenario has suppliers of its own. */
export class Purchases {
  readonly stock: StockSystem;
  readonly kitchen: Kitchen;
  readonly api: PurchasesApi;

  constructor(kitchen: Kitchen) {
    this.kitchen = kitchen;
    this.stock = kitchen.stock;
    this.api = new PurchasesApi(kitchen.stock.api);
  }

  /** Nobody can add a supplier through the API yet. */
  supplier(): Named {
    // Ends with a letter: a digit right before a quantity would look like a part of it.
    const supplier = { id: randomUUID(), name: `${SCENARIO_SUPPLIER} ${randomBytes(4).toString('hex')} на пробу` };
    addRows(this.stock.container, 'rms.suppliers', [{ ...supplier }]);
    return supplier;
  }

  async supplierNamed(name: string): Promise<Named> {
    const all = await this.api.suppliers();
    const found = all.find((one) => one.name === name);
    if (!found) throw new Error(`There is no "${name}" among ${all.map((one) => one.name).join(', ')}`);
    return { id: found.id, name };
  }

  async agree(supplier: Named, item: Named, price: string, changes: Partial<AgreedPriceBody> = {}, user?: User): Promise<AgreedPriceBody> {
    const body = priceOf(supplier, item, price, changes);
    const answer = await this.api.sendPrice(body, user ?? (await this.stock.user()));
    if (answer.status !== 201) throw new Error(`The price was not recorded, ${answerText(answer)}`);
    return body;
  }

  async order(body: OrderBody, user?: User): Promise<OrderBody> {
    const answer = await this.api.sendOrder(body, user ?? (await this.stock.user()));
    if (answer.status !== 201) throw new Error(`The order was not recorded, ${answerText(answer)}`);
    return body;
  }

  async receive(body: ReceiptBody, user?: User): Promise<ReceiptBody> {
    await this.stock.record('goods_receipt', body, user);
    return body;
  }

  /** Agrees the prices with a new supplier and orders everything for a new warehouse. */
  async deal(bought: readonly BoughtLine[], warehouse = this.stock.newWarehouse()): Promise<Deal> {
    const supplier = this.supplier();
    const lines = [];
    for (const [item, quantity, price] of bought) lines.push(orderLine(quantity, await this.agree(supplier, item, price)));
    const body = await this.order(orderOf(supplier, warehouse, lines));
    return new Deal(this, supplier, warehouse, body, bought);
  }

  /** The goods of a scenario in all three units. */
  async goods(): Promise<{ meat: StockItem; oil: StockItem; eggs: StockItem }> {
    const [meat, oil, eggs] = await Promise.all([this.kitchen.goods('kg'), this.kitchen.goods('l'), this.kitchen.goods('piece')]);
    return { meat, oil, eggs };
  }
}

interface Delivery {
  readonly body: ReceiptBody;
  lines: readonly ExactLine[];
  version: number;
}

/** One order of the running system and the same one counted with whole numbers. */
export class Deal {
  readonly supplier: Named;
  readonly warehouse: Named;
  readonly body: OrderBody;
  readonly #purchases: Purchases;
  readonly #ordered: readonly ExactLine[];
  /** In the order of recording. */
  readonly #deliveries: Delivery[] = [];

  constructor(purchases: Purchases, supplier: Named, warehouse: Named, body: OrderBody, bought: readonly BoughtLine[]) {
    this.#purchases = purchases;
    this.supplier = supplier;
    this.warehouse = warehouse;
    this.body = body;
    this.#ordered = bought.map(([item, quantity, price]) => ({ item: item.id, quantity, price }));
  }

  /** Takes goods for the order. */
  async receive(bought: readonly BoughtLine[], when = 1, user?: User): Promise<ReceiptBody> {
    const body = await this.#purchases.receive(receiptFor(this.body, linesOf(bought), { happenedAt: minutesAgo(when) }), user);
    this.remember(body);
    return body;
  }

  /** A receipt that the scenario has sent itself. */
  remember(body: ReceiptBody): void {
    this.#deliveries.push({ body, version: 1, lines: body.lines.map(({ stockItemId, quantity, price }) => ({ item: stockItemId, quantity, price })) });
  }

  async correct({ id }: ReceiptBody, prices: Readonly<Record<number, string>>): Promise<void> {
    const delivery = this.#deliveries.find(({ body }) => body.id === id);
    if (!delivery) throw new Error(`There is no receipt ${id}`);
    const { kitchen, stock } = this.#purchases;
    const answer = await kitchen.api.sendCorrection('goods_receipt', id, correctionOf(delivery.version, prices), await stock.user());
    if (answer.status !== 201) throw new Error(`The correction was not recorded, ${answerText(answer)}`);
    delivery.lines = delivery.lines.map((line, index) => ({ ...line, price: prices[index + 1] ?? line.price }));
    delivery.version += 1;
  }

  /** By the moment, and at the same moment in the order of recording. */
  #inOrder(): Delivery[] {
    return this.#deliveries.toSorted((one, other) => Date.parse(one.body.happenedAt) - Date.parse(other.body.happenedAt));
  }

  exact(): ExactComparison {
    return compareExactly(this.#ordered, this.#inOrder().flatMap(({ lines }) => lines));
  }

  shown(): Promise<ShownOrder> {
    return this.#purchases.api.order(this.body);
  }

  /** Every digit of the API, alone and in the list. */
  async check(message: string): Promise<ShownOrder> {
    const order = await this.shown();
    expect(order.state, message).toBe('received');
    expect(comparisonOf(order), message).toEqual(this.exact());
    expect(order.receipts.map(({ documentId }) => documentId), message).toEqual(this.#inOrder().map(({ body }) => body.id));
    expect((await this.#purchases.api.orders()).find(({ id }) => id === order.id), `${message}: the list says the same`).toEqual(order);
    return order;
  }
}

export interface PurchasesFixtures {
  readonly purchases: Purchases;
}

export const test = base.extend<PurchasesFixtures>({
  purchases: async ({ kitchen }, use) => {
    await use(new Purchases(kitchen));
  },
});
