import type { App, MorningOptions } from '../../app.ts';
import { buildStockApp } from '../../stock/test-support/stock-app.ts';
import { NOT_ASKED_YET } from '../../till/exchange.ts';

function notExpected(): Promise<never> {
  return Promise.reject(new Error('The test does not expect this question'));
}

/** The server with the addresses of the morning screen and without a database. */
export function buildMorningApp(changes: Partial<MorningOptions> = {}): Promise<App> {
  return buildStockApp({
    morning: { readMorning: notExpected, readVenueDay: notExpected, readDishSales: notExpected, recordTarget: notExpected, readExchangeReport: () => NOT_ASKED_YET, ...changes },
  });
}
