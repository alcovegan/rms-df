import type { App, CountsOptions } from '../../app.ts';
import { buildStockApp } from './stock-app.ts';

function notExpected(): Promise<never> {
  return Promise.reject(new Error('The test does not expect this question'));
}

/** The server with the addresses of the stock counts and without a database. */
export function buildCountsApp(changes: Partial<CountsOptions> = {}): Promise<App> {
  return buildStockApp({ counts: { readCountSheet: notExpected, readCountedItems: notExpected, readCount: notExpected, recordCount: notExpected, ...changes } });
}
