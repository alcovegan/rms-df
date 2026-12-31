import type { App, StructureOptions } from '../../app.ts';
import { buildStockApp } from '../../stock/test-support/stock-app.ts';

function notExpected(): Promise<never> {
  return Promise.reject(new Error('The test does not expect this question'));
}

/** The server with the addresses of the structure and without a database. */
export function buildStructureApp(changes: Partial<StructureOptions> = {}): Promise<App> {
  return buildStockApp({ structure: { readStructure: notExpected, addToStructure: notExpected, correctStructure: notExpected, ...changes } });
}
