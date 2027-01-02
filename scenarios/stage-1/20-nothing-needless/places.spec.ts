import { randomUUID } from 'node:crypto';

import { Access } from '../../support/access.js';
import { readTables } from '../../support/database.js';
import { mappingOf } from '../../support/json.js';
import { cookingOf, correctionOf } from '../../support/kitchen-api.js';
import { orderLine, orderOf, receiptFor } from '../../support/purchases-api.js';
import { answerOf, forVenues, NOT_ALLOWED, objectsIn } from '../../support/roles.js';
import { hireWithRoles, type RolesMember } from '../../support/several-roles.js';
import { expect, test } from '../../support/several-roles-system.js';
import { moneyOf, secretsOfSite, type RoleSite, type Sites } from '../../support/several-roles-world.js';
import { reviewOf, ShortagesApi } from '../../support/shortages-api.js';
import { documentLine, documentOf } from '../../support/stock-api.js';
import { counted, countOf } from '../../support/stock-counts-api.js';
import { riseReviewOf } from '../../support/to-deal-with-api.js';

/** Several roles do not mix: the level of one with the place of another gives nothing, for reading and for recording. */
test.describe.configure({ mode: 'default', timeout: 180_000 });

/** Manager of the venue `x` and buyer of the venue `z`, which is in another city. */
function managerAndBuyer(access: Access, { x, z }: Sites): Promise<RolesMember> {
  return hireWithRoles(access, [forVenues('manager', x.venue), forVenues('buyer', z.venue)]);
}

function addressesById({ venue, shiftId, warehouse, office, receiptId, countId, orderId, dish }: RoleSite, day: string): Record<string, string> {
  const sales = new URLSearchParams({ dishName: dish.name, dishCode: dish.code }).toString();
  return {
    day: `/api/venues/${venue.id}/days/${day}`,
    sales: `/api/venues/${venue.id}/days/${day}/sales?${sales}`,
    shift: `/api/shifts/${shiftId}`,
    stock: `/api/warehouses/${warehouse.id}/stock`,
    sheet: `/api/warehouses/${warehouse.id}/count-sheet`,
    countedItems: `/api/warehouses/${warehouse.id}/counted-items`,
    officeStock: `/api/warehouses/${office.id}/stock`,
    receipt: `/api/documents/${receiptId}`,
    countDocument: `/api/documents/${countId}`,
    count: `/api/stock-counts/${countId}`,
    order: `/api/purchase-orders/${orderId}`,
  };
}

/** What a buyer of a venue reads there: the receipts. */
const OF_A_BUYER = ['countedItems', 'receipt'];

const LISTS = ['/api/session', '/api/morning', '/api/to-deal-with', '/api/shifts', '/api/shortages', '/api/purchase-orders', '/api/off-agreement-receipts', '/api/warehouses', '/api/audit-log', '/api/users', '/api/suppliers', '/api/stock-items', '/api/dishes', '/api/preparations'];

async function textsOf(access: Access, token: string, addresses: readonly string[]): Promise<string> {
  const texts = [];
  for (const address of addresses) texts.push((await access.call('GET', address, { token })).text);
  return texts.join('\n');
}

test('a manager here and a buyer there reads there only what a buyer reads, and the lists tell no money of it', async ({ stock, sites }) => {
  const access = new Access(stock.system);
  const { x, y, z, day } = sites;
  const owner = await access.owner();
  const person = await managerAndBuyer(access, sites);

  const everything = [...LISTS, ...[x, y, z].flatMap((site) => Object.values(addressesById(site, day)))];
  const ofOwner = await textsOf(access, owner, everything);
  expect([x, y, z].flatMap(secretsOfSite).filter((secret) => !ofOwner.includes(secret)), 'the owner is told all of it').toEqual([]);

  for (const [name, address] of Object.entries(addressesById(x, day))) expect.soft((await access.call('GET', address, { token: person.token })).status, `${name} of the own venue`).toBe(200);
  for (const site of [y, z]) {
    for (const [name, address] of Object.entries(addressesById(site, day))) {
      if (site === z && OF_A_BUYER.includes(name)) {
        expect.soft((await access.call('GET', address, { token: person.token })).status, `${name} for the buyer`).toBe(200);
        continue;
      }
      const ids = [site.venue.id, site.shiftId, site.warehouse.id, site.office.id, site.receiptId, site.countId, site.orderId];
      const unknown = ids.reduce((result, id) => result.replaceAll(id, randomUUID()), address);
      const [its, none] = [await access.call('GET', address, { token: person.token }), await access.call('GET', unknown, { token: person.token })];
      expect.soft({ status: its.status, text: its.text }, `${name} of a foreign venue`).toEqual({ status: none.status, text: none.text });
      expect.soft(its.status, address).toBe(404);
    }
  }

  const lists = await textsOf(access, person.token, LISTS);
  for (const secret of secretsOfSite(y)) expect.soft(lists.includes(secret), `a list tells of the venue without a role: ${secret}`).toBe(false);
  for (const secret of moneyOf(z)) expect.soft(lists.includes(secret), `a list tells the buyer ${secret}`).toBe(false);
  for (const secret of moneyOf(x).filter((one) => one !== x.strange)) expect.soft(lists, `of the own venue: ${secret}`).toContain(secret);
  // Dearer goods need the scope of the morning and of the receipts at once.
  expect((await access.call('GET', '/api/to-deal-with', { token: person.token })).text).not.toContain(z.warehouse.id);
});

/** Every page until there is nothing older. */
async function wholeJournal(access: Access, token: string): Promise<Readonly<Record<string, unknown>>[]> {
  const entries: Readonly<Record<string, unknown>>[] = [];
  let before = '';
  for (;;) {
    const reply = await access.call('GET', `/api/audit-log${before}`, { token });
    expect(reply.status, reply.text).toBe(200);
    const page = objectsIn(reply.body, 'entries');
    entries.push(...page);
    if (mappingOf(reply.body)['hasOlder'] !== true) return entries;
    before = `?before=${String(page.at(-1)?.['id'])}`;
  }
}

test('the journal tells a manager here and a buyer there everything of the one venue and the receipts of the other', async ({ stock, sites }) => {
  const access = new Access(stock.system);
  const { x, y, z } = sites;
  const person = await managerAndBuyer(access, sites);
  const entries = await wholeJournal(access, person.token);
  const naming = (text: string, all = entries) => all.filter((entry) => JSON.stringify(entry).includes(text));
  // An entry about an order does not tell its id: it is known by its warehouse and goods.
  const ordersOf = (site: RoleSite, all = entries) => naming(site.item.name, naming(site.warehouse.name, all)).filter(({ action }) => action === 'purchase_order_recorded');
  const ofOwner = await wholeJournal(access, await access.owner());
  expect([ordersOf(x, ofOwner).length, ordersOf(z, ofOwner).length], 'the owner reads both orders').toEqual([1, 1]);
  expect(naming(x.countId).length).toBeGreaterThan(0);
  expect(ordersOf(x)).toHaveLength(1);
  expect(naming(z.receiptId).length).toBeGreaterThan(0);
  expect(naming(z.countId)).toEqual([]);
  expect(ordersOf(z)).toEqual([]);
  expect(naming(z.warehouse.name).filter(({ action }) => !String(action).startsWith('goods_receipt'))).toEqual([]);
  for (const secret of [y.warehouse.name, y.venue.name, y.receiptId, y.countId]) expect.soft(naming(secret), secret).toEqual([]);
});

const contentOf = (container: string) => JSON.stringify(Object.entries(readTables(container)).filter(([name]) => !name.endsWith('.till_exchange')));

interface Attempt {
  readonly what: string;
  readonly path: string;
  /** With the foreign thing, and the same with one that does not exist. */
  readonly foreign: object;
  readonly unknown: object;
}

async function expectRefusedAlike(access: Access, { token }: RolesMember, attempts: readonly Attempt[]): Promise<void> {
  const before = contentOf(access.container);
  for (const { what, path, foreign, unknown } of attempts) {
    const none = await access.call('POST', path, { token, body: unknown });
    const its = await access.call('POST', path, { token, body: foreign });
    expect.soft(answerOf(its), what).toEqual(answerOf(none));
    expect.soft(its.status, `${what}: ${its.text}`).toBe(404);
  }
  expect(contentOf(access.container)).toBe(before);
}

/** Everything that puts something into a warehouse. */
function recordingsInto(warehouse: { readonly id: string; readonly name: string }, { recipe }: Sites, site: RoleSite): readonly (readonly [string, object & { readonly warehouseId: string }])[] {
  return [
    ['/api/goods-receipts', documentOf(warehouse, [documentLine(site.spare, '1', '100')])],
    ['/api/stocktakes', documentOf(warehouse, [documentLine(site.spare, '1', '100')])],
    ['/api/stock-counts', countOf(warehouse, [counted(site.spare, '5')])],
    ['/api/cookings', cookingOf(warehouse, recipe, '1')],
  ];
}

const intoUnknown = ([path, body]: readonly [string, object & { readonly warehouseId: string }], what: string): Attempt => ({ what: `${path} ${what}`, path, foreign: body, unknown: { ...body, warehouseId: randomUUID() } });

test('the buyer there records a receipt there, and nothing else: no count, no cooking, no order, no review', async ({ stock, sites }) => {
  const access = new Access(stock.system);
  const { x, y, z, supplier } = sites;
  const person = await managerAndBuyer(access, sites);
  const shortages = (await new ShortagesApi(stock.api).shortages()).warehouses.flatMap(({ items }) => items);
  const line = shortages.find(({ stockItemId }) => stockItemId === z.item.id);
  if (!line) throw new Error('The owner sees the shortage of the other venue');

  const order = orderOf(supplier, z.warehouse, [orderLine('1', { id: z.agreedPriceId, stockItemId: z.item.id })]);
  const review = reviewOf([{ countId: line.countId, stockItemId: line.stockItemId, quantity: line.quantity }]);
  const forOrder = receiptFor({ id: z.orderId, warehouseId: z.warehouse.id }, [documentLine(z.spare, '1', '100')]);
  await expectRefusedAlike(access, person, [
    ...recordingsInto(z.warehouse, sites, z).filter(([path]) => path !== '/api/goods-receipts').map((one) => intoUnknown(one, 'where only a buyer')),
    ...recordingsInto(y.warehouse, sites, y).map((one) => intoUnknown(one, 'without a role')),
    { what: 'an order where only a buyer', path: '/api/purchase-orders', foreign: order, unknown: { ...order, warehouseId: randomUUID() } },
    { what: 'a receipt for an order that is not seen', path: '/api/goods-receipts', foreign: forOrder, unknown: { ...forOrder, purchaseOrderId: randomUUID() } },
    { what: 'a review of a shortage there', path: '/api/shortage-reviews', foreign: review, unknown: { ...review, shortages: [{ countId: randomUUID(), stockItemId: line.stockItemId, quantity: line.quantity }] } },
  ]);
  // Neither of the two roles decides about suppliers.
  const rise = riseReviewOf([{ warehouseId: z.warehouse.id, stockItemId: z.item.id, lastReceiptId: z.riseId, price: z.rise }]);
  expect(answerOf(await access.call('POST', '/api/price-rise-reviews', { token: person.token, body: rise }))).toEqual(NOT_ALLOWED);

  const receipt = documentOf(z.warehouse, [documentLine(z.spare, '1', '100')]);
  expect((await access.call('POST', '/api/goods-receipts', { token: person.token, body: receipt })).status).toBe(201);
  const corrected = await access.call('POST', `/api/goods-receipts/${receipt.id}/corrections`, { token: person.token, body: correctionOf(1, { 1: '100' }) });
  expect(corrected.status === 404 || corrected.status === 403, corrected.text).toBe(false);
  const own = countOf(x.warehouse, [counted(x.spare, '5')]);
  expect((await access.call('POST', '/api/stock-counts', { token: person.token, body: own })).status).toBe(201);
});

test('what one role only sees does not become recordable by another role that records elsewhere', async ({ stock, sites }) => {
  const access = new Access(stock.system);
  const { x, y, supplier } = sites;
  const person = await hireWithRoles(access, [forVenues('accountant', x.venue), forVenues('manager', y.venue)]);
  for (const path of [`/api/warehouses/${x.warehouse.id}/stock`, `/api/documents/${x.receiptId}`, `/api/purchase-orders/${x.orderId}`]) {
    expect.soft((await access.call('GET', path, { token: person.token })).status, path).toBe(200);
  }
  const order = orderOf(supplier, x.warehouse, [orderLine('1', { id: x.agreedPriceId, stockItemId: x.item.id })]);
  const correction = correctionOf(1, { 1: '1' });
  const before = contentOf(access.container);
  const unknownCorrection = await access.call('POST', `/api/goods-receipts/${randomUUID()}/corrections`, { token: person.token, body: correction });
  const itsCorrection = await access.call('POST', `/api/goods-receipts/${x.receiptId}/corrections`, { token: person.token, body: correction });
  expect(answerOf(itsCorrection)).toEqual(answerOf(unknownCorrection));
  expect(itsCorrection.status).toBe(404);
  expect(contentOf(access.container)).toBe(before);
  await expectRefusedAlike(access, person, [
    ...recordingsInto(x.warehouse, sites, x).map((one) => intoUnknown(one, 'where only an accountant')),
    { what: 'an order where only an accountant', path: '/api/purchase-orders', foreign: order, unknown: { ...order, warehouseId: randomUUID() } },
  ]);
  const own = countOf(y.warehouse, [counted(y.spare, '5')]);
  expect((await access.call('POST', '/api/stock-counts', { token: person.token, body: own })).status).toBe(201);
});
