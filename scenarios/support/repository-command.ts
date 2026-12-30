import { type CommandResult, run } from './commands.js';
import { cleanEnvironment } from './system.js';

const TIMEOUT_MS = 60_000;

/** Runs a command of a checkout with installed packages, for example `pnpm db:migrate`, with exactly these variables. */
export function runInstalled(
  directory: string,
  command: readonly string[],
  environment: Readonly<Record<string, string>>,
): Promise<CommandResult> {
  return run('pnpm', command, { cwd: directory, env: { ...cleanEnvironment(), ...environment }, timeoutMs: TIMEOUT_MS });
}
