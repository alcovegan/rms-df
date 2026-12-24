import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { FAILED } from './cli.ts';
import { REPOSITORY_ROOT } from './git.ts';

export interface ToolOptions {
  /** Folder inside the repository copy whose `node_modules` has the tool. The tool also works there. */
  readonly cwd?: string;
  readonly env?: NodeJS.ProcessEnv;
}

interface Manifest {
  readonly bin?: string | Readonly<Record<string, string>>;
}

/** The file that a package offers as a command. */
function findProgram(packageName: string, command: string, cwd: string): string {
  const directory = join(cwd, 'node_modules', packageName);
  const { bin } = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')) as Manifest;
  const file = typeof bin === 'string' ? bin : bin?.[command];
  if (!file) throw new Error(`в пакете ${packageName} нет команды ${command}`);
  return join(directory, file);
}

/**
 * Runs a tool from `node_modules` and returns its exit code. Scripts of `package.json` are not used: they are open to
 * the author of the code.
 */
export function runTool(
  [packageName, command]: readonly [packageName: string, command: string],
  args: readonly string[],
  { cwd = REPOSITORY_ROOT, env = process.env }: ToolOptions = {},
): Promise<number> {
  const child = spawn(process.execPath, [findProgram(packageName, command, cwd), ...args], { cwd, env, stdio: 'inherit' });
  // The terminal sends Ctrl+C to the tool as well. This process only waits, or cleaning up after the tool would be lost.
  const wait = (): void => undefined;
  const passOn = (): void => {
    child.kill('SIGTERM');
  };
  process.on('SIGINT', wait);
  process.on('SIGTERM', passOn);
  return new Promise<number>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code) => resolve(code ?? FAILED));
  }).finally(() => {
    process.off('SIGINT', wait);
    process.off('SIGTERM', passOn);
  });
}
