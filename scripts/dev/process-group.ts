import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';

export interface ProcessExit {
  readonly code: number | null;
  readonly signal: NodeJS.Signals | null;
  /** The program could not be started at all. */
  readonly error?: NodeJS.ErrnoException;
}

export interface ProcessGroupOptions {
  readonly cwd?: string;
  readonly env: NodeJS.ProcessEnv;
  /**
   * Opens a channel that breaks when this process is killed and cannot stop the program any more. The program gets the
   * event `disconnect`. Works only for programs on Node.
   */
  readonly hasLifeline?: boolean;
  readonly onLine: (line: string) => void;
}

export interface StopOptions {
  readonly graceMs: number;
  /** Aborted when nobody wants to wait for the end of the grace period any more. */
  readonly hurry?: AbortSignal;
}

export interface ProcessGroup {
  /** Never rejects. Resolves when the process has ended, its helpers are killed and its output is read. */
  readonly exited: Promise<ProcessExit>;
  signal(signal: NodeJS.Signals): void;
  /** Asks politely, waits and then kills. */
  stop(options: StopOptions): Promise<void>;
  kill(): void;
}

/**
 * Starts a program in a process group of its own. Ctrl+C in the terminal does not reach it, so the order of stopping
 * is ours, and one signal reaches the program together with everything it has started.
 */
export function startProcessGroup(
  command: string,
  args: readonly string[],
  { cwd, env, hasLifeline = false, onLine }: ProcessGroupOptions,
): ProcessGroup {
  const child = spawn(command, [...args], {
    ...(cwd === undefined ? {} : { cwd }),
    env,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe', ...(hasLifeline ? ['ipc' as const] : [])],
  });
  for (const stream of [child.stdout, child.stderr]) {
    if (stream) createInterface({ input: stream }).on('line', onLine);
  }

  let hasEnded = false;
  const signalGroup = (signal: NodeJS.Signals): void => {
    // The system may give the number of an ended process to somebody else.
    if (child.pid === undefined || hasEnded) return;
    try {
      process.kill(-child.pid, signal);
    } catch (error) {
      // The group is empty (ESRCH) or, on macOS, holds only ended processes that nobody has collected yet (EPERM).
      const { code } = error as NodeJS.ErrnoException;
      if (code !== 'ESRCH' && code !== 'EPERM') throw error;
    }
  };

  const exited = new Promise<ProcessExit>((resolve) => {
    child.once('error', (error) => {
      if (child.pid === undefined) resolve({ code: null, signal: null, error });
    });
    // Helpers of an ended program are of no use, and they would keep its output open.
    child.once('exit', () => {
      signalGroup('SIGKILL');
      hasEnded = true;
    });
    child.once('close', (code, signal) => resolve({ code, signal }));
  });

  return {
    exited,
    signal: signalGroup,
    kill: () => signalGroup('SIGKILL'),
    async stop({ graceMs, hurry }) {
      const finished = new AbortController();
      const patience = AbortSignal.any([finished.signal, ...(hurry ? [hurry] : [])]);
      signalGroup('SIGTERM');
      // An aborted sleep rejects. That only means that the waiting is over.
      const graceIsOver = sleep(graceMs, undefined, { signal: patience }).catch(() => undefined);
      await Promise.race([exited, graceIsOver]);
      finished.abort();
      signalGroup('SIGKILL');
      await exited;
    },
  };
}
