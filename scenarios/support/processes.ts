import { readdirSync, readFileSync } from 'node:fs';

import { lines, runSync } from './commands.js';

export interface ProcessInfo {
  readonly pid: number;
  readonly parentPid: number;
  /** Together with the pid it identifies a process even if the system reuses the pid. */
  readonly startedAt: string;
  readonly command: string;
}

/** The start time is a text in the language of the person who runs the scenarios, unless told otherwise. */
const PLAIN_DATES = { ...process.env, LC_ALL: 'C' };
const PROCESS_LINE = /^(\d+)\s+(\d+)\s+(\w+)\s+(\w+\s+\w+\s+\d+\s+[\d:]+\s+\d+)\s+(.*)$/;

/** Every live process of the machine. Zombies are skipped: they are finished and only wait to be reaped. */
export function listProcesses(): ProcessInfo[] {
  return lines(runSync('ps', ['-axww', '-o', 'pid=,ppid=,state=,lstart=,command='], PLAIN_DATES)).flatMap((line) => {
    const [, pid, parentPid, state, startedAt, command] = PROCESS_LINE.exec(line) ?? [];
    if (!pid || !parentPid || !state || !startedAt || command === undefined || state.startsWith('Z')) return [];
    return [{ pid: Number(pid), parentPid: Number(parentPid), startedAt, command }];
  });
}

export function descendantsOf(rootPid: number, processes: readonly ProcessInfo[] = listProcesses()): ProcessInfo[] {
  const found = processes.filter((candidate) => candidate.pid === rootPid);
  for (const parent of found) {
    found.push(...processes.filter((candidate) => candidate.parentPid === parent.pid && !found.includes(candidate)));
  }
  return found;
}

function pidsWithEnvironmentOnLinux(entry: string): number[] {
  return readdirSync('/proc')
    .filter((name) => /^\d+$/.test(name))
    .filter((pid) => {
      try {
        return readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').includes(entry);
      } catch {
        // The process has ended or belongs to another user, so it is not ours.
        return false;
      }
    })
    .map(Number);
}

function pidsWithEnvironmentOnMac(entry: string): number[] {
  return lines(runSync('ps', ['-axEww', '-o', 'pid=,command=']))
    .filter((line) => line.split(/\s+/).includes(entry))
    .map((line) => Number.parseInt(line, 10));
}

/**
 * Processes that inherited the given environment entry. Unlike the process tree, it also finds those that were
 * detached or whose parent has already died.
 */
export function processesWithEnvironment(name: string, value: string): ProcessInfo[] {
  const entry = `${name}=${value}`;
  const pids = new Set(process.platform === 'linux' ? pidsWithEnvironmentOnLinux(entry) : pidsWithEnvironmentOnMac(entry));
  return listProcesses().filter((candidate) => pids.has(candidate.pid));
}

export function stillRunning(remembered: readonly ProcessInfo[]): ProcessInfo[] {
  const alive = listProcesses();
  return remembered.filter((known) =>
    alive.some((candidate) => candidate.pid === known.pid && candidate.startedAt === known.startedAt),
  );
}

export function sendSignal(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(pid, signal);
  } catch (error) {
    // ESRCH: the process has already ended, which is what the caller wants.
    if (!(error instanceof Error && 'code' in error && error.code === 'ESRCH')) throw error;
  }
}
