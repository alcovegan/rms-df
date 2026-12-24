import { cpSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { runSync } from './commands.js';
import { cleanEnvironment } from './system.js';

function repositoryRoot(): string {
  return runSync('git', ['rev-parse', '--show-toplevel'], cleanEnvironment()).trim();
}

export interface Checkout {
  readonly directory: string;
  remove(): void;
}

/**
 * Copies the working tree the way a new developer would receive it: without node_modules, .env, build results and
 * anything else that is ignored by git. Uncommitted changes are included, so a scenario checks the current code.
 */
export function createCheckout(): Checkout {
  const root = repositoryRoot();
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'rms-scenario-checkout-')));
  const files = runSync('git', ['-C', root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], cleanEnvironment())
    .split('\0')
    .filter((file) => file !== '' && existsSync(join(root, file)));
  for (const file of files) {
    const target = resolve(directory, file);
    mkdirSync(dirname(target), { recursive: true });
    cpSync(join(root, file), target);
  }
  return {
    directory,
    remove: () => rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }),
  };
}
