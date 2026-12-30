import { type ChildProcess, spawn } from 'node:child_process';
import { join } from 'node:path';

import { acceptsConnections } from './ports.js';
import { cleanEnvironment } from './system.js';
import { waitFor } from './waiting.js';

/** The programs of RMS without `pnpm dev`: this is how staging starts them. */
const PROGRAMS = {
  server: 'apps/server/src/main.ts',
  till: 'apps/training-till/src/main.ts',
} as const;

export type ProgramName = keyof typeof PROGRAMS;

const START_TIMEOUT_MS = 30_000;
const REFUSAL_TIMEOUT_MS = 20_000;

export interface ProgramOptions {
  /** Of a checkout with installed packages. */
  readonly directory: string;
  readonly environment: Readonly<Record<string, string>>;
}

/** One program on its own. Whoever starts it has to call `kill`. */
export class Program {
  readonly #child: ChildProcess;
  #output = '';
  #exitCode: number | null | undefined;

  constructor(name: ProgramName, { directory, environment }: ProgramOptions) {
    this.#child = spawn(process.execPath, [join(directory, PROGRAMS[name])], {
      cwd: directory,
      env: { ...cleanEnvironment(), ...environment },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const collect = (chunk: Buffer) => {
      this.#output += chunk.toString('utf8');
    };
    this.#child.stdout?.on('data', collect);
    this.#child.stderr?.on('data', collect);
    // `close` and not `exit`: by then everything it has printed is here.
    this.#child.once('close', (code) => {
      this.#exitCode = code;
    });
  }

  get output(): string {
    return this.#output;
  }

  async waitUntilListening(port: number, host: string): Promise<void> {
    await waitFor(`the program listens on ${host}:${port}`, START_TIMEOUT_MS, async () => {
      if (this.#exitCode !== undefined) throw new Error(`The program has ended with ${this.#exitCode}:\n${this.#output}`);
      return (await acceptsConnections(port, host)) || undefined;
    });
  }

  /** The exit code of a program that must not work with what it was given. */
  waitUntilRefused(): Promise<number | null> {
    return waitFor('the program refuses to start', REFUSAL_TIMEOUT_MS, () => this.#exitCode).catch((error: unknown) => {
      throw new Error(`The program still works. Its output:\n${this.#output}`, { cause: error });
    });
  }

  kill(): void {
    this.#child.kill('SIGKILL');
  }
}
