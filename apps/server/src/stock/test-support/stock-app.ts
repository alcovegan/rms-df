import { type App, buildApp, type StockOptions } from '../../app.ts';
import type { StockReader } from '../stock-store.ts';

export const ANNA = { id: '019b7000-0000-7000-8000-000000000501', name: 'Анна Волкова', position: 'управляющий' };

function notExpected(): Promise<never> {
  return Promise.reject(new Error('The test does not expect this question'));
}

const NO_READER: StockReader = {
  readWarehouses: notExpected,
  readStockItems: notExpected,
  readStock: notExpected,
  readAuditLog: notExpected,
};

/** The server without a database. Anna is the only person it knows. */
export function buildStockApp(changes: Partial<StockOptions>): Promise<App> {
  return buildApp({
    readDatabaseTime: notExpected,
    stock: {
      readUsers: async () => [ANNA],
      findUser: async (id) => (id === ANNA.id ? ANNA : undefined),
      recordDocument: notExpected,
      reader: NO_READER,
      ...changes,
    },
  });
}
