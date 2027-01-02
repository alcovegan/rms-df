import { Access } from '../../support/access.js';
import { recipeOf, take } from '../../support/kitchen-api.js';
import { orderLine, orderOf, priceOf } from '../../support/purchases-api.js';
import { answerOf, forGroup, forVenues, hireWithRole, NOT_ALLOWED, objectsIn } from '../../support/roles.js';
import { expect, test } from '../../support/roles-system.js';

/** What is common to the group is seen by whoever has the section, and changed only by a role for the whole group. */
test.describe.configure({ mode: 'default', timeout: 120_000 });

test('the purchaser of a city sees the agreed prices and cannot change them, the one of the whole group can', async ({ stock, world }) => {
  const access = new Access(stock.system);
  const whole = await hireWithRole(access, forGroup('purchasing_manager'));
  const body = priceOf(world.supplier, world.a2.item, '77.7', { validFrom: '2027-01-01' });
  const prices = async () => (await access.call('GET', '/api/suppliers', { token: world.purchaser.token })).text;
  expect(await prices()).toContain(world.supplier.name);
  expect(await prices()).toContain('641.29');
  const before = access.count('rms.agreed_prices');
  expect(answerOf(await access.call('POST', '/api/agreed-prices', { token: world.purchaser.token, body }))).toEqual(NOT_ALLOWED);
  expect(access.count('rms.agreed_prices')).toBe(before);
  expect((await access.call('POST', '/api/agreed-prices', { token: whole.token, body })).status).toBe(201);
  expect(await prices()).toContain(body.id);
});

test('the chef of a city sees the recipes and cannot change them, the one of the whole group can', async ({ stock, world }) => {
  const access = new Access(stock.system);
  const whole = await hireWithRole(access, forGroup('chef'));
  const body = recipeOf({ id: world.recipe.preparationId, name: '' }, '2', [take(world.a1.item, '0.3')]);
  const seen = await access.call('GET', '/api/preparations', { token: world.chef.token });
  expect(objectsIn(seen.body, 'preparations').map(({ id }) => id)).toContain(world.recipe.preparationId);
  const before = access.count('rms.recipes');
  expect(answerOf(await access.call('POST', '/api/recipes', { token: world.chef.token, body }))).toEqual(NOT_ALLOWED);
  expect(access.count('rms.recipes')).toBe(before);
  expect((await access.call('POST', '/api/recipes', { token: whole.token, body })).status).toBe(201);
});

test('a manager orders for the own venue without a limit, an assistant of the same venue cannot order', async ({ stock, world }) => {
  const access = new Access(stock.system);
  const { a1, supplier, manager } = world;
  const assistant = await hireWithRole(access, forVenues('assistant_manager', a1.venue));
  const price = priceOf(supplier, a1.item, '11', { validFrom: '2027-01-01' });
  const whole = await hireWithRole(access, forGroup('purchasing_manager'));
  expect((await access.call('POST', '/api/agreed-prices', { token: whole.token, body: price })).status).toBe(201);
  const order = orderOf(supplier, a1.warehouse, [orderLine('100000', price)]);
  expect(answerOf(await access.call('POST', '/api/purchase-orders', { token: assistant.token, body: order }))).toEqual(NOT_ALLOWED);
  expect(access.count('rms.purchase_orders', `id = '${order.id}'`)).toBe(0);
  const made = await access.call('POST', '/api/purchase-orders', { token: manager.token, body: order });
  expect(made.status, made.text).toBe(201);
  expect((await access.call('GET', `/api/purchase-orders/${order.id}`, { token: assistant.token })).status, 'the assistant sees it').toBe(200);
});
