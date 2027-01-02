import { Access } from '../../support/access.js';
import { recipeOf, take } from '../../support/kitchen-api.js';
import { priceOf } from '../../support/purchases-api.js';
import { answerOf, forCities, forGroup, forVenues, NOT_ALLOWED, objectsIn } from '../../support/roles.js';
import { hireWithRoles } from '../../support/several-roles.js';
import { expect, test } from '../../support/several-roles-system.js';

/** What is common to the group is changed by one role that both decides there and works for the whole group. */
test.describe.configure({ mode: 'default', timeout: 120_000 });

test('a recipe: not by a chef of a city who is a brand manager of the group, but by a chef of the group who manages a venue', async ({ stock, sites }) => {
  const access = new Access(stock.system);
  const { x, z, recipe } = sites;
  const body = recipeOf({ id: recipe.preparationId, name: '' }, '2', [take(x.item, '0.3')]);
  const not = await hireWithRoles(access, [forCities('chef', x.city), forGroup('brand_manager')]);
  expect(answerOf(await access.call('POST', '/api/recipes', { token: not.token, body }))).toEqual(NOT_ALLOWED);
  expect(access.count('rms.recipes', `id = '${body.id}'`)).toBe(0);
  const may = await hireWithRoles(access, [forGroup('chef'), forVenues('manager', x.venue)]);
  expect((await access.call('POST', '/api/recipes', { token: may.token, body })).status).toBe(201);

  // What is common is seen by whoever sees the section somewhere.
  const buyer = await hireWithRoles(access, [forVenues('buyer', z.venue), forCities('purchasing_manager', x.city)]);
  const dishes = objectsIn((await access.call('GET', '/api/dishes', { token: buyer.token })).body, 'dishes');
  const dish = dishes.find(({ id }) => id === x.dish.id) ?? {};
  expect(Object.keys(dish)).toContain('recipes');
  expect(Object.keys(dish)).not.toContain('price');
});

test('an agreed price: not by a purchasing manager of a city who is an accountant of the group, but by one of the group', async ({ stock, sites }) => {
  const access = new Access(stock.system);
  const { x, supplier } = sites;
  const body = priceOf(supplier, x.spare, '77.7', { validFrom: '2027-01-01' });
  const not = await hireWithRoles(access, [forCities('purchasing_manager', x.city), forGroup('accountant')]);
  expect(answerOf(await access.call('POST', '/api/agreed-prices', { token: not.token, body }))).toEqual(NOT_ALLOWED);
  expect(access.count('rms.agreed_prices', `id = '${body.id}'`)).toBe(0);
  const may = await hireWithRoles(access, [forGroup('purchasing_manager'), forVenues('manager', x.venue)]);
  expect((await access.call('POST', '/api/agreed-prices', { token: may.token, body })).status).toBe(201);
});
