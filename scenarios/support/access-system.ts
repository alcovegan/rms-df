import { START_TIMEOUT_MS } from './system.js';
import { runStockSystem, test as base } from './stock-system.js';

export { expect } from '@playwright/test';

/**
 * A system of the scenarios of signing in alone. They add people and owners, and the scenarios of earlier tickets count
 * the people of the system that they share: Playwright gives another worker to a fixture that is defined anew.
 */
export const test = base.extend<object, { readonly signingIn: undefined }>({
  signingIn: [async ({}, use) => use(undefined), { scope: 'worker', auto: true }],
  stock: [runStockSystem, { scope: 'worker', timeout: START_TIMEOUT_MS }],
});
