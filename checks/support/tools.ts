import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { FAILED, InterruptedError } from './cli.ts';
import { REPOSITORY_ROOT } from './git.ts';

export interface ToolOptions {
  /** Folder inside the repository copy whose `node_modules` has the tool. The tool also works there. */
  readonly cwd?: string;
  readonly env?: NodeJS.ProcessEnv;
}

const MAX_OUTPUT_BYTES = 256 * 1024 * 1024;

/** Name of a package and of the command in it. */
export type Tool = readonly [packageName: string, command: string];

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
 * the author of the code. If the check is asked to stop, waits for the tool to clean up and throws.
 */
export async function runTool(
  [packageName, command]: Tool,
  args: readonly string[],
  { cwd = REPOSITORY_ROOT, env = process.env }: ToolOptions = {},
): Promise<number> {
  const child = spawn(process.execPath, [findProgram(packageName, command, cwd), ...args], { cwd, env, stdio: 'inherit' });
  let isInterrupted = false;
  // The terminal sends Ctrl+C to the tool as well, so here it is only remembered.
  const remember = (): void => {
    isInterrupted = true;
  };
  const passOn = (): void => {
    isInterrupted = true;
    child.kill('SIGTERM');
  };
  process.on('SIGINT', remember);
  process.on('SIGTERM', passOn);
  try {
    const exitCode = await new Promise<number>((resolve, reject) => {
      child.once('error', reject);
      child.once('close', (code) => resolve(code ?? FAILED));
    });
    if (isInterrupted) throw new InterruptedError();
    return exitCode;
  } finally {
    process.off('SIGINT', remember);
    process.off('SIGTERM', passOn);
  }
}

/** Runs a tool that answers quickly and returns what it has printed, whatever its exit code says. */
export function readOutputOfTool([packageName, command]: Tool, args: readonly string[]): string {
  const { stdout, error } = spawnSync(process.execPath, [findProgram(packageName, command, REPOSITORY_ROOT), ...args], {
    cwd: REPOSITORY_ROOT,
    encoding: 'utf8',
    maxBuffer: MAX_OUTPUT_BYTES,
  });
  if (error) throw error;
  return stdout;
}
