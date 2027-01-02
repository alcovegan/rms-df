import { randomUUID } from 'node:crypto';

import { Access } from '../../support/access.js';
import { readTables } from '../../support/database.js';
import { mappingOf } from '../../support/json.js';
import { cookingOf, correctionOf } from '../../support/kitchen-api.js';
import { orderLine, orderOf, receiptFor } from '../../support/purchases-api.js';
import { answerOf, type Member, NOT_ALLOWED, objectsIn } from '../../support/roles.js';
import { expect, test } from '../../support/roles-system.js';
import { addressesById, addressesOf, type Site, secretsOf, secretsOfCity, secretsOfGroup, type World } from '../../support/roles-world.js';
import { reviewOf } from '../../support/shortages-api.js';
import { documentLine, documentOf } from '../../support/stock-api.js';
import { counted, countOf } from '../../support/stock-counts-api.js';
import { riseReviewOf } from '../../support/to-deal-with-api.js';

/** S37 and S38: nothing of a foreign venue is told, and nothing is recorded there. */
test.describe.configure({ mode: 'default', timeout: 180_000 });

/** What the scenario finds of these texts in the answers to these addresses. */
async function foundIn(access: Access, token: string, addresses: readonly string[], secrets: readonly string[]): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  for (const address of addresses) {
    const { text } = await access.call('GET', address, { token });
    // An answer may repeat what the address itself has asked about.
    for (const secret of secrets) if (!address.includes(secret) && text.includes(secret) && !found.has(secret)) found.set(secret, address);
  }
  return found;
}

type Viewer = 'manager' | 'buyer' | 'purchaser' | 'chef';

/** The secrets of everything that this person has no venue in. */
function foreignTo(world: World, who: Viewer): { readonly sites: readonly Site[]; readonly secrets: readonly string[] } {
  const sites = who === 'manager' ? [world.a2, world.b1] : [world.b1];
  const people = [world.stranger.name, world.stranger.phone, world.stranger.id];
  return { sites, secrets: [...sites.flatMap(secretsOf), ...secretsOfCity(world.b1), ...secretsOfGroup(world), ...people] };
}

test('the owner is told every one of these names and sums, so their absence elsewhere says something', async ({ stock, world }) => {
  const access = new Access(stock.system);
  const owner = await access.owner();
  const sites = [world.a1, world.a2, world.b1];
  const central = [`/api/warehouses/${world.central.id}/stock`, `/api/documents/${world.central.receiptId}`, `/api/shifts/${world.lone.shiftId}`];
  const addresses = [...new Set([...sites.flatMap((site) => addressesOf(site, world.day)), ...central])];
  const secrets = [...sites.flatMap(secretsOf), ...sites.flatMap(secretsOfCity), ...secretsOfGroup(world), world.stranger.name, world.stranger.phone];
  const missing = new Set(secrets);
  for (const address of addresses) {
    const { text } = await access.call('GET', address, { token: owner });
    for (const secret of missing) if (text.includes(secret)) missing.delete(secret);
  }
  expect([...missing]).toEqual([]);
});

test('no answer to the manager, the buyer, the purchaser and the chef has a name, an id or a sum of a foreign venue', async ({ stock, world }) => {
  const access = new Access(stock.system);
  for (const who of ['manager', 'buyer', 'purchaser', 'chef'] as const) {
    const { token } = world[who];
    const { sites, secrets } = foreignTo(world, who);
    // The journal is read to its end.
    let before = '';
    for (;;) {
      const reply = await access.call('GET', `/api/audit-log${before}`, { token });
      for (const secret of secrets) expect.soft(reply.text.includes(secret), `the journal tells the ${who} ${secret}`).toBe(false);
      if (reply.status !== 200 || mappingOf(reply.body)['hasOlder'] !== true) break;
      before = `?before=${String(objectsIn(reply.body, 'entries').at(-1)?.['id'])}`;
    }
    // Their own addresses and the foreign ones: a refusal may not tell anything either.
    const addresses = [...new Set([...addressesOf(world.a1, world.day), ...sites.flatMap((site) => addressesById(site, world.day))])];
    expect.soft(Object.fromEntries(await foundIn(access, token, addresses, secrets)), who).toEqual({});
  }
});

/** The same address with ids that nobody has ever had. */
function withRandomIds(address: string, site: Site, world: World): string {
  const ids = [site.venue.id, site.shiftId, site.warehouse.id, site.office.id, site.receiptId, site.countId, site.orderId, world.central.id, world.central.receiptId, world.lone.shiftId];
  return ids.reduce((result, id) => result.replaceAll(id, randomUUID()), address);
}

test('a foreign thing by its address answers to the manager byte for byte like one that does not exist', async ({ stock, world }) => {
  const access = new Access(stock.system);
  const { token } = world.manager;
  for (const address of addressesById(world.a1, world.day)) {
    const own = await access.call('GET', address, { token });
    expect.soft(own.status, `of the own venue: ${address} ${own.text}`).toBe(200);
  }
  const central = [`/api/warehouses/${world.central.id}/stock`, `/api/documents/${world.central.receiptId}`, `/api/shifts/${world.lone.shiftId}`];
  const foreign = [
    ...[world.a2, world.b1].flatMap((site) => addressesById(site, world.day).map((address) => [address, withRandomIds(address, site, world)] as const)),
    ...central.map((address) => [address, withRandomIds(address, world.a1, world)] as const),
  ];
  for (const [address, unknown] of foreign) {
    const [its, none] = [await access.call('GET', address, { token }), await access.call('GET', unknown, { token })];
    expect.soft({ status: its.status, text: its.text }, address).toEqual({ status: none.status, text: none.text });
    expect.soft(its.status, address).toBe(404);
  }
  // The same for the place in the journal from which older entries are asked.
  const entry = (await access.journal()).find(({ documentId }) => documentId === world.b1.receiptId);
  expect(entry).toBeDefined();
  const ask = (before: string) => access.call('GET', `/api/audit-log?before=${before}`, { token });
  const [its, none] = [await ask(String(entry?.['id'])), await ask(randomUUID())];
  expect({ status: its.status, text: its.text }).toEqual({ status: none.status, text: none.text });
});

const contentOf = (container: string) => JSON.stringify(Object.entries(readTables(container)).filter(([name]) => !name.endsWith('.till_exchange')));

interface Attempt {
  readonly what: string;
  readonly path: string;
  readonly by: Member;
  /** With the foreign thing, and the same with one that does not exist. */
  readonly foreign: object;
  readonly unknown: object;
}

async function expectRefusedAlike(access: Access, attempts: readonly Attempt[]): Promise<void> {
  const before = contentOf(access.container);
  for (const { what, path, by, foreign, unknown } of attempts) {
    // The one that does not exist goes first: what is wrongly recorded for the other must not change its answer.
    const none = await access.call('POST', path, { token: by.token, body: unknown });
    const its = await access.call('POST', path, { token: by.token, body: foreign });
    expect.soft(answerOf(its), what).toEqual(answerOf(none));
    expect.soft(its.status, `${what}: ${its.text}`).toBe(404);
  }
  expect(contentOf(access.container)).toBe(before);
}

test('recording into a foreign warehouse is refused like into one that does not exist, and no table changes', async ({ stock, world }) => {
  const access = new Access(stock.system);
  const { manager, purchaser, a1, a2, b1, central, recipe, supplier } = world;
  const attempts: Attempt[] = [];
  for (const [whose, warehouse, item] of [['the other city', b1.warehouse, b1.item], ['the other venue', a2.warehouse, a2.item], ['the whole group', central, a1.item]] as const) {
    const receipt = documentOf(warehouse, [documentLine(a1.item, '1', '10')]);
    const opening = documentOf(warehouse, [documentLine(item, '1', '10')]);
    const count = countOf(warehouse, [counted(a1.item, '1')]);
    const cooking = cookingOf(warehouse, recipe, '1');
    for (const [path, body] of [['/api/goods-receipts', receipt], ['/api/stocktakes', opening], ['/api/stock-counts', count], ['/api/cookings', cooking]] as const) {
      attempts.push({ what: `${path} into a warehouse of ${whose}`, path, by: manager, foreign: body, unknown: { ...body, warehouseId: randomUUID() } });
    }
    // A repeat of an id that is taken already: the place is looked at first.
    const repeated = { ...receipt, id: a1.receiptId };
    attempts.push({ what: `a taken id into a warehouse of ${whose}`, path: '/api/goods-receipts', by: manager, foreign: repeated, unknown: { ...repeated, warehouseId: randomUUID() } });
  }
  // A manager orders for the warehouses of the own venues alone, the purchaser of a city for those of that city.
  const order = orderOf(supplier, a2.warehouse, [orderLine('1', { id: a2.agreedPriceId, stockItemId: a2.item.id })]);
  attempts.push({ what: 'an order of the manager into the other venue', path: '/api/purchase-orders', by: manager, foreign: order, unknown: { ...order, warehouseId: randomUUID() } });
  const far = orderOf(supplier, b1.warehouse, [orderLine('1', { id: b1.agreedPriceId, stockItemId: b1.item.id })]);
  attempts.push({ what: 'an order of the purchaser into the other city', path: '/api/purchase-orders', by: purchaser, foreign: far, unknown: { ...far, warehouseId: randomUUID() } });
  await expectRefusedAlike(access, attempts);
});

test('a correction of a foreign document is refused like one of a document that does not exist', async ({ stock, world }) => {
  const access = new Access(stock.system);
  const before = contentOf(access.container);
  for (const documentId of [world.b1.receiptId, world.a2.receiptId, world.central.receiptId]) {
    const correction = correctionOf(1, { 1: '1' });
    const send = (id: string) => access.call('POST', `/api/goods-receipts/${id}/corrections`, { token: world.manager.token, body: correction });
    const none = await send(randomUUID());
    const its = await send(documentId);
    expect.soft(answerOf(its)).toEqual(answerOf(none));
    expect.soft(its.status, its.text).toBe(404);
  }
  expect(contentOf(access.container)).toBe(before);
});

test('a foreign order in a receipt and a foreign line in a review spoil the whole request, and say nothing', async ({ stock, world }) => {
  const access = new Access(stock.system);
  const { manager, purchaser, a1, b1 } = world;
  const receipt = receiptFor({ id: b1.orderId, warehouseId: a1.warehouse.id }, [documentLine(a1.item, '1', '10')]);
  const attempts: Attempt[] = [{ what: 'a receipt in the own warehouse for a foreign order', path: '/api/goods-receipts', by: manager, foreign: receipt, unknown: { ...receipt, purchaseOrderId: randomUUID() } }];

  const own = { countId: a1.countId, stockItemId: a1.item.id, quantity: '1' };
  const shortages = reviewOf([own, { countId: b1.countId, stockItemId: b1.item.id, quantity: '1' }]);
  attempts.push({ what: 'a review of shortages with one foreign line', path: '/api/shortage-reviews', by: manager, foreign: shortages, unknown: { ...shortages, shortages: [own, { countId: randomUUID(), stockItemId: b1.item.id, quantity: '1' }] } });

  const rise = { warehouseId: a1.warehouse.id, stockItemId: a1.item.id, lastReceiptId: a1.riseId, price: a1.rise };
  const far = { warehouseId: b1.warehouse.id, stockItemId: b1.item.id, lastReceiptId: b1.riseId, price: b1.rise };
  const rises = riseReviewOf([rise, far]);
  attempts.push({ what: 'a review of prices with one foreign line', path: '/api/price-rise-reviews', by: purchaser, foreign: rises, unknown: { ...rises, priceRises: [rise, { ...far, warehouseId: randomUUID() }] } });
  await expectRefusedAlike(access, attempts);
});

test('the buyer of one city finds no order of the other, and changes nothing about its purchases', async ({ stock, world }) => {
  const access = new Access(stock.system);
  const { buyer, a1, b1 } = world;
  const before = contentOf(access.container);
  // S38: a buyer has no orders at all, not even of the own city.
  expect(answerOf(await access.call('GET', `/api/purchase-orders/${b1.orderId}`, { token: buyer.token }))).toEqual(NOT_ALLOWED);
  const receipt = documentOf(b1.warehouse, [documentLine(b1.item, '1', '10')]);
  expect((await access.call('POST', '/api/goods-receipts', { token: buyer.token, body: receipt })).status).toBe(404);
  const own = receiptFor({ id: a1.orderId, warehouseId: a1.warehouse.id }, [documentLine(a1.item, '1', '10')]);
  expect((await access.call('POST', '/api/goods-receipts', { token: buyer.token, body: own })).status, 'an order for who does not see orders').toBe(404);
  expect(contentOf(access.container)).toBe(before);
});
