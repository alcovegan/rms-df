import { Access } from '../../support/access.js';
import { mappingOf } from '../../support/json.js';
import { correctionOf } from '../../support/kitchen-api.js';
import { forCities, forVenues, hireWithRole, objectsIn } from '../../support/roles.js';
import { expect, test } from '../../support/roles-system.js';
import { documentLine, documentOf } from '../../support/stock-api.js';

/** What a role does not see is left out of the answer, not sent as null. */
test.describe.configure({ mode: 'default', timeout: 120_000 });

/** Every name of a field anywhere in the answer. */
function fieldsOf(value: unknown): Set<string> {
  const found = new Set<string>();
  const walk = (one: unknown): void => {
    if (Array.isArray(one)) {
      for (const inner of one) walk(inner);
      return;
    }
    if (typeof one !== 'object' || one === null) return;
    for (const [name, inner] of Object.entries(one)) {
      found.add(name);
      walk(inner);
    }
  };
  walk(value);
  return found;
}

async function ask(access: Access, token: string, path: string): Promise<unknown> {
  const { status, body, text } = await access.call('GET', path, { token });
  expect(status, `${path}: ${text}`).toBe(200);
  return body;
}

const COSTS = ['costing', 'cost', 'foodCost', 'problem', 'missing'];

test('without «Себестоимость» the shifts of an assistant have no cost, no food cost and nothing that tells them', async ({ stock, world }) => {
  const access = new Access(stock.system);
  const assistant = await hireWithRole(access, forVenues('assistant_manager', world.a1.venue));
  const owner = await access.owner();
  for (const path of ['/api/shifts', `/api/shifts/${world.a1.shiftId}`]) {
    const [all, own] = [await ask(access, owner, path), await ask(access, assistant.token, path)];
    expect([...fieldsOf(all)], `${path} for the owner`).toEqual(expect.arrayContaining(['costing', 'cost', 'foodCost']));
    expect(COSTS.filter((name) => fieldsOf(own).has(name)), path).toEqual([]);
    expect(JSON.stringify(own), path).not.toContain(world.a1.cost);
    expect(JSON.stringify(own), path).toContain(world.a1.revenue);
  }
});

test('the prices of dishes are only for who sees sale prices, the recipes stay', async ({ stock, world }) => {
  const access = new Access(stock.system);
  const dishOf = async (token: string) => objectsIn(await ask(access, token, '/api/dishes'), 'dishes').find(({ id }) => id === world.a1.dish.id) ?? {};
  const all = await dishOf(await access.owner());
  expect(Object.keys(all)).toEqual(expect.arrayContaining(['price', 'recipes']));
  const purchaser = await dishOf(world.purchaser.token);
  expect(Object.keys(purchaser).toSorted()).toEqual(Object.keys(all).filter((name) => name !== 'price').toSorted());
  expect(Object.keys(await dishOf(world.chef.token))).toEqual(expect.arrayContaining(['price', 'recipes']));
});

test('what is to be dealt with has no stock below zero without «Склад», and no dearer goods without «Приёмка»', async ({ stock, world }) => {
  const access = new Access(stock.system);
  const brand = await hireWithRole(access, forCities('brand_manager', world.a1.city));
  const of = async (token: string) => Object.keys(mappingOf(await ask(access, token, '/api/to-deal-with')));
  expect(await of(world.manager.token)).toEqual(expect.arrayContaining(['belowZero', 'priceRises']));
  expect((await of(brand.token)).filter((name) => name === 'belowZero' || name === 'priceRises')).toEqual([]);
  const chef = await of(world.chef.token);
  expect(chef).toContain('belowZero');
  expect(chef).not.toContain('priceRises');
});

test('the day of a venue names no documents to who does not see receipts, the causes stay', async ({ stock, world }) => {
  const access = new Access(stock.system);
  const path = `/api/venues/${world.a1.venue.id}/days/${world.day}`;
  const all = mappingOf(await ask(access, await access.owner(), path));
  const own = mappingOf(await ask(access, world.chef.token, path));
  expect([...fieldsOf(all['items'])]).toEqual(expect.arrayContaining(['documents']));
  expect([...fieldsOf(own['items'])].filter((name) => name === 'documents' || name === 'hasEarlierDocuments')).toEqual([]);
  expect(JSON.stringify(own)).not.toContain(world.a1.receiptId);
  expect(own['causes']).toEqual(all['causes']);
  expect(objectsIn(own, 'items')).toHaveLength(objectsIn(all, 'items').length);
});

test('without «Склад» the answer to a receipt and to its correction tells nothing about the stock, also when repeated', async ({ stock, world }) => {
  const access = new Access(stock.system);
  const { a1, buyer } = world;
  const owner = await access.owner();
  const receipt = documentOf(a1.warehouse, [documentLine(a1.item, '1', a1.price)]);
  const send = (token: string, path: string, body: object) => access.call('POST', path, { token, body });
  const answers = [await send(buyer.token, '/api/goods-receipts', receipt), await send(buyer.token, '/api/goods-receipts', receipt)];
  const correction = correctionOf(1, { 1: a1.rise });
  const address = `/api/goods-receipts/${receipt.id}/corrections`;
  answers.push(await send(buyer.token, address, correction), await send(buyer.token, address, correction));
  expect(answers.map(({ status }) => status)).toEqual([201, 200, 201, 200]);
  for (const { body, text } of answers) expect.soft(Object.keys(mappingOf(body)), text).not.toContain('items');
  // Another one: the same receipt in another name would be another content.
  const own = await send(owner, '/api/goods-receipts', documentOf(a1.warehouse, [documentLine(a1.item, '1', a1.price)]));
  expect(Object.keys(mappingOf(own.body)), own.text).toContain('items');
});
