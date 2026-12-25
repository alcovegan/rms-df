import { type App, type KitchenOptions } from '../app.ts';
import { buildStockApp } from '../stock/test-support/stock-app.ts';

function notExpected(): Promise<never> {
  return Promise.reject(new Error('The test does not expect this question'));
}

/** The server with all of its addresses and without a database. */
export function buildKitchenApp(changes: Partial<KitchenOptions> = {}): Promise<App> {
  return buildStockApp({
    kitchen: {
      readPreparations: notExpected,
      recordRecipe: notExpected,
      recordCooking: notExpected,
      correctPrices: notExpected,
      readDocument: notExpected,
      ...changes,
    },
  });
}
