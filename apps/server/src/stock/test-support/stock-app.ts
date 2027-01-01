import { type App, buildApp, type PeopleOptions, type StockOptions } from '../../app.ts';
import { ANNA, createOnlyAnna } from '../../users/test-support/signed-in.ts';
import type { StockReader } from '../stock-store.ts';

function notExpected(): Promise<never> {
  return Promise.reject(new Error('The test does not expect this question'));
}

const NO_READER: StockReader = {
  readWarehouses: notExpected,
  readStockItems: notExpected,
  readStock: notExpected,
  readAuditLog: notExpected,
};

/** The server without a database. Anna is the only person who is signed in. */
export function buildStockApp(changes: Partial<StockOptions>, people: Partial<PeopleOptions> = {}): Promise<App> {
  return buildApp({
    readDatabaseTime: notExpected,
    people: createOnlyAnna(people),
    stock: {
      readUsers: async () => [{ ...ANNA, access: 'active' }],
      findUser: notExpected,
      recordDocument: notExpected,
      reader: NO_READER,
      ...changes,
    },
  });
}
