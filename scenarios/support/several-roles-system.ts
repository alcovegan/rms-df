import { test as base } from './roles-system.js';
import { buildSites, type Sites } from './several-roles-world.js';
import { START_TIMEOUT_MS } from './system.js';

export { expect } from '@playwright/test';

const SITES_TIMEOUT_MS = START_TIMEOUT_MS + 300_000;

/** The system of the scenarios of roles with the venues of ticket 20, made once for a worker. */
export const test = base.extend<object, { readonly sites: Sites }>({
  sites: [async ({ stock }, use) => use(await buildSites(stock)), { scope: 'worker', timeout: SITES_TIMEOUT_MS }],
});
