import { randomUUID } from 'node:crypto';

import { Access } from '../../support/access.js';
import { mappingOf } from '../../support/json.js';
import { correctionOf } from '../../support/kitchen-api.js';
import { orderLine, orderOf, receiptFor } from '../../support/purchases-api.js';
import { answerOf, forVenues, objectsIn } from '../../support/roles.js';
import { hireWithRoles } from '../../support/several-roles.js';
import { expect, test } from '../../support/several-roles-system.js';
import { documentLine, documentOf } from '../../support/stock-api.js';

/** A part of an answer that belongs to another section is decided place by place. */
test.describe.configure({ mode: 'default', timeout: 180_000 });

const COSTS = ['costing', 'cost', 'foodCost', 'problem', 'missing'];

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

test('one list of shifts has the cost of the venue where a chef and none of the venue where an assistant', async ({ stock, sites }) => {
  const access = new Access(stock.system);
  const { x, y } = sites;
  const person = await hireWithRoles(access, [forVenues('assistant_manager', x.venue), forVenues('chef', y.venue)]);
  const shiftIn = async (token: string, id: string) => objectsIn(await ask(access, token, '/api/shifts'), 'shifts').find((shift) => shift['id'] === id);
  const owner = await access.owner();
  expect([...fieldsOf(await shiftIn(owner, x.shiftId))]).toEqual(expect.arrayContaining(['cost', 'foodCost']));
  const [ofX, ofY] = [await shiftIn(person.token, x.shiftId), await shiftIn(person.token, y.shiftId)];
  expect(ofX && ofY).toBeTruthy();
  expect(COSTS.filter((name) => fieldsOf(ofX).has(name))).toEqual([]);
  expect(JSON.stringify(ofX)).not.toContain(x.cost);
  expect(JSON.stringify(ofY)).toContain(y.cost);
  const [oneX, oneY] = [await ask(access, person.token, `/api/shifts/${x.shiftId}`), await ask(access, person.token, `/api/shifts/${y.shiftId}`)];
  expect(COSTS.filter((name) => fieldsOf(oneX).has(name))).toEqual([]);
  expect(JSON.stringify(oneX)).not.toContain(x.cost);
  expect([...fieldsOf(oneY)]).toEqual(expect.arrayContaining(['cost', 'foodCost']));
});

test('below zero, dearer goods and the documents of a day are told only for the venues of their own section', async ({ stock, sites }) => {
  const access = new Access(stock.system);
  const { x, y, day } = sites;
  /** The venues whose goods are named in this part of what is to be dealt with. */
  const toldIn = async (token: string, part: 'belowZero' | 'priceRises') => {
    const text = JSON.stringify(mappingOf(await ask(access, token, '/api/to-deal-with'))[part] ?? []);
    return [x, y].filter(({ warehouse }) => text.includes(warehouse.id) || text.includes(warehouse.name)).map(({ venue }) => venue.name);
  };
  const both = [x.venue.name, y.venue.name];
  const owner = await access.owner();
  expect(await toldIn(owner, 'belowZero')).toEqual(both);
  expect(await toldIn(owner, 'priceRises')).toEqual(both);

  const brand = await hireWithRoles(access, [forVenues('brand_manager', x.venue), forVenues('manager', y.venue)]);
  expect(await toldIn(brand.token, 'belowZero')).toEqual([y.venue.name]);
  expect(await toldIn(brand.token, 'priceRises')).toEqual([y.venue.name]);
  const chef = await hireWithRoles(access, [forVenues('chef', x.venue), forVenues('manager', y.venue)]);
  expect(await toldIn(chef.token, 'belowZero')).toEqual(both);
  expect(await toldIn(chef.token, 'priceRises')).toEqual([y.venue.name]);

  const dayOf = (venueId: string) => ask(access, brand.token, `/api/venues/${venueId}/days/${day}`);
  const [ofX, ofY] = [await dayOf(x.venue.id), await dayOf(y.venue.id)];
  expect(JSON.stringify(ofX)).not.toContain(x.receiptId);
  expect([...fieldsOf(mappingOf(ofX)['items'])].filter((name) => name === 'documents' || name === 'hasEarlierDocuments')).toEqual([]);
  expect([...fieldsOf(mappingOf(ofY)['items'])]).toContain('documents');
});

test('the answer to a receipt tells the stock where the stock is seen and not where the person only buys', async ({ stock, sites }) => {
  const access = new Access(stock.system);
  const { x, z } = sites;
  const person = await hireWithRoles(access, [forVenues('manager', x.venue), forVenues('buyer', z.venue)]);
  for (const [site, isSeen] of [[x, true], [z, false]] as const) {
    const receipt = documentOf(site.warehouse, [documentLine(site.spare, '1', '100')]);
    const correction = correctionOf(1, { 1: '100.5' });
    const send = (path: string, body: object) => access.call('POST', path, { token: person.token, body });
    const address = `/api/goods-receipts/${receipt.id}/corrections`;
    const answers = [await send('/api/goods-receipts', receipt), await send('/api/goods-receipts', receipt), await send(address, correction), await send(address, correction)];
    expect(answers.map(({ status }) => status), site.venue.name).toEqual([201, 200, 201, 200]);
    for (const { body, text } of answers) expect.soft(Object.keys(mappingOf(body)).includes('items'), `${site.venue.name}: ${text}`).toBe(isSeen);
  }
});

test('a receipt takes the order of the own venue, and the order of the venue where only a buyer is like none', async ({ stock, sites }) => {
  const access = new Access(stock.system);
  const { x, z, supplier } = sites;
  const person = await hireWithRoles(access, [forVenues('manager', x.venue), forVenues('buyer', z.venue)]);
  // An order of its own: one that has come is not offered any more, and other scenarios need theirs waiting.
  const order = orderOf(supplier, x.warehouse, [orderLine('1', { id: x.agreedPriceId, stockItemId: x.item.id })]);
  expect((await access.call('POST', '/api/purchase-orders', { token: await access.owner(), body: order })).status).toBe(201);
  const send = (body: object) => access.call('POST', '/api/goods-receipts', { token: person.token, body });
  const into = (site: typeof x, orderId: string) => receiptFor({ id: orderId, warehouseId: site.warehouse.id }, [documentLine(site.spare, '1', '100')]);
  const [none, its] = [await send(into(z, randomUUID())), await send(into(z, z.orderId))];
  expect(answerOf(its)).toEqual(answerOf(none));
  expect(its.status, its.text).toBe(404);
  // The order of one venue does not go into the warehouse of another, whatever is seen of both.
  expect([200, 201]).not.toContain((await send(into(z, order.id))).status);
  const own = await send(into(x, order.id));
  expect(own.status, own.text).toBe(201);
});
