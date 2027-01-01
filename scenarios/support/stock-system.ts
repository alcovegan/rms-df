import { randomBytes, randomUUID } from 'node:crypto';

import type { Checkout } from './checkout.js';
import { addCopyOfRow } from './database.js';
import { connectTill } from './exchange.js';
import { attachOutputOnFailure, test as base } from './fixtures.js';
import { PageLine } from './page-line.js';
import { prepareSessions, withGuest } from './sessions.js';
import { ShiftsApi } from './shifts-api.js';
import type { StatusAnswer } from './status-api.js';
import {
  type DocumentBody,
  type DocumentKind,
  type Named,
  StockApi,
  type StockItem,
  type StockRow,
  type User,
} from './stock-api.js';
import { type DevSystem, findFreePorts, START_TIMEOUT_MS, startSystem } from './system.js';
import type { TrainingTill } from './training-till.js';

export { expect } from '@playwright/test';

/** The database keeps the real time, so a moment taken from the clock of the server is seen at once. The training till lives by the clock of the server. */
export const SERVER_CLOCK_OFFSET_MS = 3 * 3_600_000;
/** Neither the zone of the till nor UTC, otherwise a day counted by a wrong clock would look right on some machines. */
const MACHINE_TIME_ZONE = 'America/New_York';
const WAREHOUSES = 'rms.warehouses';
const LISTS = [
  '/api/users',
  '/api/warehouses',
  '/api/stock-items',
  '/api/audit-log',
  '/api/preparations',
  '/api/suppliers',
  '/api/purchase-orders',
  '/api/off-agreement-receipts',
] as const;

/** How the names of warehouses that scenarios add begin. */
export const SCENARIO_WAREHOUSE = 'Кладовая';
/** And the names of goods and preparations that scenarios add. */
export const SCENARIO_ITEM = 'Проба';

export const CHICKEN = 'Куриное филе';
export const CREAM = 'Сливки 33%';
export const EGG = 'Яйцо';
export const ANNA = 'Анна Волкова';
export const PETR = 'Пётр Лебедев';
export const OLGA = 'Ольга Соколова';

function named<T extends Named>(all: readonly T[], name: string): T {
  const found = all.find((one) => one.name === name);
  if (!found) throw new Error(`There is no "${name}" among ${all.map((one) => one.name).join(', ')}`);
  return found;
}

/** One running system with the training group M. Scenarios share it, and every scenario takes a warehouse of its own. */
export class StockSystem {
  readonly system: DevSystem;
  readonly api: StockApi;
  readonly shifts: ShiftsApi;
  readonly till: TrainingTill;
  /** What the server said before there was any group, to the guest of `sessions.ts`. */
  readonly answersWithoutGroup: Readonly<Record<string, StatusAnswer>>;

  constructor(system: DevSystem, till: TrainingTill, answersWithoutGroup: Readonly<Record<string, StatusAnswer>>) {
    this.system = system;
    this.till = till;
    this.api = new StockApi(system.ports.server);
    this.shifts = new ShiftsApi(system.ports.server);
    this.answersWithoutGroup = answersWithoutGroup;
  }

  get container(): string {
    return this.system.databaseContainer;
  }

  async user(name = ANNA): Promise<User> {
    return named(await this.api.users(), name);
  }

  async item(name = CHICKEN): Promise<StockItem> {
    return named(await this.api.stockItems(), name);
  }

  /** An empty warehouse that no other scenario knows. */
  newWarehouse(): Named {
    const warehouse = { id: randomUUID(), name: `${SCENARIO_WAREHOUSE} ${randomBytes(4).toString('hex')}` };
    addCopyOfRow(this.container, WAREHOUSES, warehouse);
    return warehouse;
  }

  /** Records a new document and returns what has become of its items. */
  async record(kind: DocumentKind, body: DocumentBody, user?: User): Promise<StatusAnswer> {
    const answer = await this.api.send(kind, body, user ?? (await this.user()));
    if (answer.status !== 201) {
      throw new Error(`The ${kind} was not recorded, ${answer.status}: ${JSON.stringify(answer.body)}`);
    }
    return answer;
  }

  /** The only item of the warehouse. */
  async onlyRow(warehouse: Named): Promise<StockRow | undefined> {
    const rows = await this.api.stock(warehouse);
    if (rows.length > 1) throw new Error(`Expected one item, got ${JSON.stringify(rows)}`);
    return rows[0];
  }
}

export interface TestFixtures {
  /** Everything between the page of the scenario and the server. */
  readonly pageLine: PageLine;
  readonly outputOnFailure: void;
  /** Nothing of a scenario may still be written while the next one counts rows. */
  readonly quietEnd: void;
}
export interface WorkerFixtures {
  readonly stock: StockSystem;
}

/** One system with the group M for as long as the worker lives. */
export const runStockSystem = async ({ checkout }: { readonly checkout: Checkout }, use: (stock: StockSystem) => Promise<void>): Promise<void> => {
  const ports = await findFreePorts();
  const system = await startSystem({
    directory: checkout.directory,
    ports,
    nodeClockOffsetMs: SERVER_CLOCK_OFFSET_MS,
    environment: { TILL_POLL_SECONDS: '1', TILL_RETRY_SECONDS: '2', TRAINING_TILL_SHIFTS: 'none', TZ: MACHINE_TIME_ZONE },
  });
  try {
    const api = new StockApi(ports.server);
    const answers = await withGuest(ports.server, () => Promise.all(LISTS.map(async (path) => [path, await api.ask(path)] as const)));
    const { exitCode, output } = await system.runCommand('group:create', 'M');
    if (exitCode !== 0) throw new Error(`The training group was not created:\n${output}`);
    await prepareSessions(ports.server);
    await use(new StockSystem(system, connectTill(ports, checkout.directory), Object.fromEntries(answers)));
  } finally {
    system.destroy();
  }
};

export const test = base.extend<TestFixtures, WorkerFixtures>({
  stock: [runStockSystem, { scope: 'worker', timeout: START_TIMEOUT_MS }],
  outputOnFailure: [
    async ({ stock }, use, testInfo) => {
      await use();
      await attachOutputOnFailure(testInfo, stock.system);
    },
    { auto: true },
  ],
  quietEnd: [
    async ({ stock }, use, testInfo) => {
      await use();
      if (testInfo.status === testInfo.expectedStatus) await stock.shifts.waitUntilCalculated();
    },
    { auto: true },
  ],
  pageLine: async ({ page }, use) => {
    const line = new PageLine(page);
    await line.connect();
    await use(line);
    await line.disconnect();
  },
});
