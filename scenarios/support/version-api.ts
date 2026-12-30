import { docker } from './docker.js';
import type { DevSystem } from './system.js';
import { readTillAccess } from './training-till.js';

/** The number and the time of a version that never was. */
export const VERSION = '776b49af0c1d2e3f4a5b6c7d8e9f001122334455';
export const VERSION_TIME = '2026-12-30T21:05:00.000Z';
export const VERSION_PATH = '/api/system/version';

/** Known to the scenario, so that it can start a second server next to the one of `pnpm dev`. */
export const APP_PASSWORD = 'scenario-app-password';

/** Everything `apps/server` needs to work with the database and the till of a running system. */
export function serverEnvironment(system: DevSystem, directory: string, port: number): Record<string, string> {
  const { login, password } = readTillAccess(directory);
  return {
    PORT: String(port),
    DATABASE_URL: `postgres://rms_app:${APP_PASSWORD}@127.0.0.1:${system.ports.database}/rms`,
    TILL_URL: `http://127.0.0.1:${system.ports.till}`,
    TILL_LOGIN: login,
    TILL_PASSWORD: password,
    TILL_TIME_ZONE: 'Europe/Moscow',
    TILL_POLL_SECONDS: '300',
    TILL_RETRY_SECONDS: '60',
  };
}

/** The database is away while the action runs, and comes back even if the action fails. */
export async function withoutDatabase(system: DevSystem, action: () => Promise<void>): Promise<void> {
  try {
    docker('stop', system.databaseContainer);
    await action();
  } finally {
    docker('start', system.databaseContainer);
  }
}
