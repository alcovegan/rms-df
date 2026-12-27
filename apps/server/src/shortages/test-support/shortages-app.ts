import type { App, ShortagesOptions } from '../../app.ts';
import { buildStockApp } from '../../stock/test-support/stock-app.ts';

function notExpected(): Promise<never> {
  return Promise.reject(new Error('The test does not expect this question'));
}

/** The server with the addresses of the shortages and without a database. */
export function buildShortagesApp(changes: Partial<ShortagesOptions> = {}): Promise<App> {
  return buildStockApp({ shortages: { readShortages: notExpected, recordReview: notExpected, ...changes } });
}
