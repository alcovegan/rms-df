import type { App, PurchasesOptions } from '../../app.ts';
import { buildStockApp } from '../../stock/test-support/stock-app.ts';

function notExpected(): Promise<never> {
  return Promise.reject(new Error('The test does not expect this question'));
}

/** The server with the addresses of the purchases and without a database. */
export function buildPurchasesApp(changes: Partial<PurchasesOptions> = {}): Promise<App> {
  return buildStockApp({
    purchases: {
      readSuppliers: notExpected,
      readOrders: notExpected,
      readOrder: notExpected,
      readOffAgreementReceipts: notExpected,
      recordAgreedPrice: notExpected,
      recordOrder: notExpected,
      ...changes,
    },
  });
}
