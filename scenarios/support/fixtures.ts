import { test as base, type TestInfo } from '@playwright/test';

import { type Checkout, createCheckout } from './checkout.js';
import { prepareSessions } from './sessions.js';
import { DevSystem, findFreePorts, type LaunchOptions, START_TIMEOUT_MS, startSystem } from './system.js';

export { expect } from '@playwright/test';

/** On top of the start itself: assertions and cleanup. */
const REST_OF_SCENARIO_MS = 120_000;

type OwnLaunchOptions = Partial<Omit<LaunchOptions, 'directory'>>;

export interface TestFixtures {
  /** Runs `pnpm dev` for one scenario without waiting for it, and removes everything it started afterwards. */
  readonly launch: (options?: OwnLaunchOptions) => Promise<DevSystem>;
}

export interface WorkerFixtures {
  /** A copy of the repository as on a new machine: nothing is installed until the first `pnpm dev`. */
  readonly checkout: Checkout;
}

export async function attachOutputOnFailure(testInfo: TestInfo, system: DevSystem): Promise<void> {
  if (testInfo.status === testInfo.expectedStatus) return;
  await testInfo.attach(`pnpm dev, ${system.project}`, { body: system.output, contentType: 'text/plain' });
}

export const test = base.extend<TestFixtures, WorkerFixtures>({
  checkout: [
    async ({}, use) => {
      const checkout = createCheckout();
      try {
        await use(checkout);
      } finally {
        checkout.remove();
      }
    },
    { scope: 'worker' },
  ],
  launch: async ({ checkout }, use, testInfo) => {
    const systems: DevSystem[] = [];
    try {
      await use(async (options = {}) => {
        const system = new DevSystem({
          ...options,
          directory: checkout.directory,
          ports: options.ports ?? (await findFreePorts()),
        });
        systems.push(system);
        return system;
      });
    } finally {
      for (const system of systems) {
        await attachOutputOnFailure(testInfo, system);
        system.destroy();
      }
    }
  },
});

/** Time limit for a scenario that starts the system itself the given number of times. */
export function allowStarts(count: number): void {
  test.setTimeout(count * START_TIMEOUT_MS + REST_OF_SCENARIO_MS);
}

/**
 * Starts one system for all scenarios of the calling file. Every scenario must leave it running and in order.
 * Call at the top level of the file.
 */
export function shareSystem(options: Pick<OwnLaunchOptions, 'nodeClockOffsetMs' | 'environment'> = {}): () => DevSystem {
  let shared: DevSystem | undefined;
  test.beforeAll(async ({ checkout }) => {
    allowStarts(1);
    const ports = await findFreePorts();
    shared = await startSystem({ ...options, directory: checkout.directory, ports });
    await prepareSessions(ports.server);
  });
  test.afterEach(async ({}, testInfo) => {
    if (shared) await attachOutputOnFailure(testInfo, shared);
  });
  test.afterAll(() => {
    shared?.destroy();
  });
  return () => {
    if (!shared) throw new Error('The shared system has not been started');
    return shared;
  };
}
