import { attachOutputOnFailure, test } from './fixtures.js';
import { findFreePort } from './ports.js';
import { prepareSessions } from './sessions.js';
import { ShiftsApi } from './shifts-api.js';
import { type DevSystem, findFreePorts, START_TIMEOUT_MS, startSystem, type SystemPorts } from './system.js';
import { TillLine } from './till-line.js';
import { readTillAccess, type TillAccess, TrainingTill } from './training-till.js';

export const POLL_SECONDS = 1;
/** Longer than a poll, so that both can be told apart. */
export const RETRY_SECONDS = 2;

/** The machine lives in another time zone than the till, otherwise a mix-up would stay unseen where both are the same. */
const MACHINE_TIME_ZONE = 'America/New_York';

/** Variables that make RMS ask the till at the other end of the line, and often. */
export function fastExchange(line: Pick<TillLine, 'url'>, { login, password }: TillAccess): Record<string, string> {
  return {
    TILL_URL: line.url,
    TILL_LOGIN: login,
    TILL_PASSWORD: password,
    TILL_POLL_SECONDS: String(POLL_SECONDS),
    TILL_RETRY_SECONDS: String(RETRY_SECONDS),
  };
}

export function connectTill(ports: SystemPorts, directory: string): TrainingTill {
  return new TrainingTill(`http://127.0.0.1:${ports.till}`, readTillAccess(directory));
}

export interface Exchange {
  readonly system: DevSystem;
  readonly till: TrainingTill;
  readonly line: TillLine;
  readonly api: ShiftsApi;
}

/**
 * Starts one system for all scenarios of the calling file: RMS talks to its training till over a line that the
 * scenarios may break. Before every scenario the till is empty and the line works. RMS remembers what it has loaded.
 * Call at the top level of the file.
 */
export function shareExchange(): () => Exchange {
  let shared: Exchange | undefined;
  test.beforeAll(async ({ checkout }) => {
    test.setTimeout(START_TIMEOUT_MS);
    const ports = await findFreePorts();
    const till = connectTill(ports, checkout.directory);
    const line = new TillLine(await findFreePort(), till.url);
    await line.connect();
    try {
      const system = await startSystem({
        directory: checkout.directory,
        ports,
        environment: { ...fastExchange(line, till.access), TRAINING_TILL_SHIFTS: 'none', TZ: MACHINE_TIME_ZONE },
      });
      await prepareSessions(ports.server);
      shared = { system, line, till, api: new ShiftsApi(ports.server) };
    } catch (error) {
      await line.cut();
      throw error;
    }
  });
  test.beforeEach(async () => {
    if (!shared) return;
    shared.line.repair();
    await shared.till.reset();
  });
  test.afterEach(async ({}, testInfo) => {
    if (shared) await attachOutputOnFailure(testInfo, shared.system);
  });
  test.afterAll(async () => {
    shared?.system.destroy();
    await shared?.line.cut();
  });
  return () => {
    if (!shared) throw new Error('The shared system has not been started');
    return shared;
  };
}
