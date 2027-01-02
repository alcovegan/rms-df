import { buildWorld, type World } from './roles-world.js';
import { START_TIMEOUT_MS } from './system.js';
import { runStockSystem, type StockSystem, test as base } from './stock-system.js';

export { expect } from '@playwright/test';

const WORLD_TIMEOUT_MS = START_TIMEOUT_MS + 300_000;

/**
 * A system of the scenarios of roles alone: they add people, roles, cities and venues that the scenarios of earlier tickets
 * would count. See `access-system.ts`.
 */
export const test = base.extend<object, { readonly roles: undefined; readonly stock: StockSystem; readonly world: World }>({
  roles: [async ({}, use) => use(undefined), { scope: 'worker', auto: true }],
  stock: [runStockSystem, { scope: 'worker', timeout: START_TIMEOUT_MS }],
  world: [async ({ stock }, use) => use(await buildWorld(stock)), { scope: 'worker', timeout: WORLD_TIMEOUT_MS }],
});
