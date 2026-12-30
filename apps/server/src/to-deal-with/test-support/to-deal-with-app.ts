import type { App, ToDealWithOptions } from '../../app.ts';
import { buildStockApp } from '../../stock/test-support/stock-app.ts';

function notExpected(): Promise<never> {
  return Promise.reject(new Error('The test does not expect this question'));
}

/** The server with the addresses of what is to be dealt with today and without a database. */
export function buildToDealWithApp(changes: Partial<ToDealWithOptions> = {}): Promise<App> {
  return buildStockApp({ toDealWith: { readToDealWith: notExpected, recordRiseReview: notExpected, ...changes } });
}
