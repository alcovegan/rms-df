import { setTimeout as sleep } from 'node:timers/promises';

import type { Part } from './lifecycle.ts';
import { type ProcessExit, type ProcessGroup, startProcessGroup } from './process-group.ts';

const READY_TIMEOUT_MS = 60_000;
const READY_POLL_MS = 100;
const PROBE_TIMEOUT_MS = 5_000;
const STOP_GRACE_MS = 5_000;

export interface ProcessPartOptions {
  readonly name: string;
  /** Arguments of Node: the script, which has to end on the event `disconnect`, and its own arguments. */
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  /** The part is ready as soon as this address answers, no matter what. */
  readonly url: string;
  readonly log: (line: string) => void;
}

function describeExit({ code, signal, error }: ProcessExit): string {
  if (error) return error.message;
  return signal ? `сигнал ${signal}` : `код ${code}`;
}

async function responds(url: string): Promise<boolean> {
  try {
    await fetch(url, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    return true;
  } catch {
    // Not listening yet.
    return false;
  }
}

/** A program on Node that works until the system is stopped. */
export function createProcessPart({ name, args, cwd, env, url, log }: ProcessPartOptions): Part {
  const { promise: ended, resolve: reportEnd } = Promise.withResolvers<string>();
  let group: ProcessGroup | undefined;

  return {
    name,
    ended,
    async start({ stopping }) {
      group = startProcessGroup(process.execPath, args, { cwd, env, hasLifeline: true, onLine: log });
      const explainEnd = (exit: ProcessExit) => `Неожиданно завершился ${name}: ${describeExit(exit)}.`;
      const exited = group.exited.then((exit) => {
        reportEnd(explainEnd(exit));
        return exit;
      });

      const deadline = performance.now() + READY_TIMEOUT_MS;
      while (!(await responds(url))) {
        stopping.throwIfAborted();
        if (performance.now() > deadline) throw new Error(`${name} не ответил по адресу ${url} вовремя.`);
        const exit = await Promise.race([exited, sleep(READY_POLL_MS)]);
        if (exit) throw new Error(explainEnd(exit));
      }
    },
    async stop({ hurry }) {
      await group?.stop({ graceMs: STOP_GRACE_MS, hurry });
    },
  };
}
