import { type ChildProcess, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

import { prepareShiftedNodeClock, type ShiftedNodeClock } from './clock.js';
import { type CommandResult, run } from './commands.js';
import { databaseContainer, mountedVolumes, projectContainers, projectVolumes, removeProject } from './docker.js';
import { findFreePort, takenPorts } from './ports.js';
import { descendantsOf, type ProcessInfo, processesWithEnvironment, sendSignal, stillRunning } from './processes.js';
import { dismissGuest, registerSystem } from './sessions.js';
import { waitFor } from './waiting.js';

/** Includes installing dependencies and, on a new machine, downloading the PostgreSQL image. */
export const START_TIMEOUT_MS = 300_000;
export const STOP_TIMEOUT_MS = 30_000;
/** `pnpm` may return a moment before the operating system has removed the last process. */
const SETTLE_TIMEOUT_MS = 3_000;
const PROBE_TIMEOUT_MS = 6_000;
const CLEANUP_ATTEMPTS = 10;
const CLEANUP_PAUSE_MS = 300;
const OUTPUT_TAIL_LENGTH = 4_000;
const COMMAND_PREVIEW_LENGTH = 200;
const PROJECT_VARIABLE = 'COMPOSE_PROJECT_NAME';
/**
 * `pnpm dev` asks its training till every 15 seconds. That would change the database and take the only place at the till
 * in the middle of a scenario, so here RMS leaves the till alone after the first time unless the scenario wants it otherwise.
 */
const QUIET_TILL = { TILL_POLL_SECONDS: '300' };

/** What the outer `pnpm test:scenarios`, Playwright or the developer's shell must not pass on to the system. */
const FOREIGN_VARIABLE =
  /^(npm_.*|pnpm_config_.*|pnpm_script_.*|init_cwd|compose_.*|port|.*_port|host|rms_.*|staging_.*|git_.*|database_.*|postgres_.*|pg[a-z]+|node_options|node_env|till_.*|training_till_.*|test_.*|playwright_.*|pw_?test_.*|force_color|debug.*|vite_.*)$/i;

/**
 * Every program of `pnpm dev` with a port of its own. The scenarios give each of them a free port, watch that nobody
 * listens anywhere else and that no port stays taken.
 *
 * A NEW PROGRAM: add its line here in a change that lands before its code. Without it the program takes its default
 * port in every system of the scenarios, and two of them collide. A variable that no program reads yet does no harm.
 */
export const PORT_VARIABLES = {
  PORT: 'server',
  WEB_PORT: 'web',
  DATABASE_PORT: 'database',
  TRAINING_TILL_PORT: 'till',
} as const;
export type PortVariable = keyof typeof PORT_VARIABLES;
export type Program = (typeof PORT_VARIABLES)[PortVariable];
export type SystemPorts = Readonly<Record<Program, number>>;

const VARIABLES_BY_PROGRAM = Object.entries(PORT_VARIABLES);

export interface Leftovers {
  readonly processes: string[];
  readonly containers: string[];
  readonly ports: number[];
}

export const NOTHING_LEFT: Leftovers = { processes: [], containers: [], ports: [] };

export interface LaunchOptions {
  /** Directory of a checkout, see `createCheckout`. */
  readonly directory: string;
  readonly ports: SystemPorts;
  /** Pass the project of a stopped system to start it again with its data. */
  readonly project?: string;
  /** Port variables that must stay unset, so that the system falls back to its defaults. */
  readonly unsetPorts?: readonly PortVariable[];
  /** Moves the clock of all Node processes of the system, while the database keeps the real time. */
  readonly nodeClockOffsetMs?: number;
  /** Path of an ES module that every Node process of the system loads first. */
  readonly preload?: string;
  /** More variables for `pnpm dev`, for example another till. An undefined one stays unset. */
  readonly environment?: Readonly<Record<string, string | undefined>>;
}

export async function findFreePorts(): Promise<SystemPorts> {
  const ports: [Program, number][] = [];
  for (const program of Object.values(PORT_VARIABLES)) ports.push([program, await findFreePort()]);
  // Every program of the table has got its port, which the type of `fromEntries` cannot express.
  return Object.fromEntries(ports) as SystemPorts;
}

export function createProjectName(): string {
  return `rms-scenario-${process.pid}-${randomBytes(4).toString('hex')}`;
}

export function cleanEnvironment(): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(process.env).filter(([name]) => !FOREIGN_VARIABLE.test(name)));
}

function systemEnvironment(options: LaunchOptions, project: string, nodeOptions: string): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = {
    ...cleanEnvironment(),
    [PROJECT_VARIABLE]: project,
    ...Object.fromEntries(VARIABLES_BY_PROGRAM.map(([name, program]) => [name, String(options.ports[program])])),
    ...(nodeOptions === '' ? {} : { NODE_OPTIONS: nodeOptions }),
    ...QUIET_TILL,
    ...options.environment,
  };
  for (const variable of options.unsetPorts ?? []) delete environment[variable];
  return environment;
}

async function respondsOk(url: string): Promise<true | undefined> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    await response.arrayBuffer();
    return response.ok ? true : undefined;
  } catch {
    // Not listening yet: the caller polls until the deadline.
    return undefined;
  }
}

/** One `pnpm dev` with its own Docker project and ports. */
export class DevSystem {
  readonly project: string;
  readonly ports: SystemPorts;
  readonly webUrl: string;
  /** The page "Система работает". */
  readonly statusPageUrl: string;
  readonly statusUrl: string;
  /** Resolves when `pnpm dev` itself ends. */
  readonly exited: Promise<CommandResult>;

  readonly #child: ChildProcess;
  readonly #pid: number;
  readonly #directory: string;
  readonly #environment: NodeJS.ProcessEnv;
  /** Temporary files of the system go here, so that they disappear together with it. */
  readonly #temporaryDirectory: string;
  readonly #shiftedClock: ShiftedNodeClock | undefined;
  #output = '';
  #hasExited = false;
  /** Processes seen so far: they are recognised later even if they dropped their environment. */
  readonly #seen = new Map<string, ProcessInfo>();

  constructor(options: LaunchOptions) {
    this.project = options.project ?? createProjectName();
    this.ports = options.ports;
    registerSystem([options.ports.server, options.ports.web], { project: this.project });
    this.webUrl = `http://127.0.0.1:${options.ports.web}/`;
    this.statusPageUrl = `${this.webUrl}system`;
    this.statusUrl = `http://127.0.0.1:${options.ports.server}/api/system/status`;
    this.#directory = options.directory;
    this.#shiftedClock =
      options.nodeClockOffsetMs === undefined ? undefined : prepareShiftedNodeClock(options.nodeClockOffsetMs);
    const preload = options.preload === undefined ? undefined : `--import=${pathToFileURL(options.preload).href}`;
    const nodeOptions = [this.#shiftedClock?.nodeOptions, preload].filter((option) => option !== undefined).join(' ');
    this.#temporaryDirectory = mkdtempSync(join(tmpdir(), 'rms-scenario-tmp-'));
    this.#environment = {
      ...systemEnvironment(options, this.project, nodeOptions),
      TMPDIR: this.#temporaryDirectory,
    };
    // Its own process group, like a command started from a terminal.
    this.#child = spawn('pnpm', ['dev'], {
      cwd: this.#directory,
      env: this.#environment,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const collect = (chunk: Buffer) => {
      this.#output += chunk.toString('utf8');
    };
    this.#child.stdout?.on('data', collect);
    this.#child.stderr?.on('data', collect);
    this.exited = new Promise((resolve, reject) => {
      this.#child.once('error', reject);
      this.#child.once('exit', (exitCode) => {
        this.#hasExited = true;
        resolve({ exitCode, output: this.#output });
      });
    });
    this.exited.catch(() => {
      this.#hasExited = true;
    });
    if (this.#child.pid === undefined) throw new Error('Could not start "pnpm dev": is pnpm installed?');
    this.#pid = this.#child.pid;
    liveSystems.add(this);
  }

  get output(): string {
    return this.#output;
  }

  get hasExited(): boolean {
    return this.#hasExited;
  }

  get databaseContainer(): string {
    return databaseContainer(this.project);
  }

  async waitUntilReady(): Promise<void> {
    await waitFor(`"pnpm dev" serves ${this.statusUrl} and ${this.webUrl}`, START_TIMEOUT_MS, async () => {
      if (this.#hasExited) throw new Error(`"pnpm dev" ended before the system was ready:\n${this.#outputTail()}`);
      return (await respondsOk(this.statusUrl)) && (await respondsOk(this.webUrl));
    }).catch((error: unknown) => {
      throw new Error(`The system did not start. Its output:\n${this.#outputTail()}`, { cause: error });
    });
    this.#assertIsolated();
  }

  /** Runs another command of the repository against this system, for example `pnpm db:migrate`. */
  runCommand(...args: string[]): Promise<CommandResult> {
    // A group is created in a database without people: whoever has only asked leaves first.
    if (args[0] === 'group:create') dismissGuest(this.project);
    return run('pnpm', args, { cwd: this.#directory, env: this.#environment, timeoutMs: STOP_TIMEOUT_MS * 2 });
  }

  /** Live processes started by `pnpm dev`, directly or not. */
  processes(): ProcessInfo[] {
    const found = [
      ...processesWithEnvironment(PROJECT_VARIABLE, this.project),
      ...(this.#hasExited ? [] : descendantsOf(this.#pid)),
    ];
    for (const process of found) this.#seen.set(`${process.pid} ${process.startedAt}`, process);
    return stillRunning([...this.#seen.values()]);
  }

  /** Ctrl+C: the terminal signals the whole foreground process group. */
  pressCtrlC(): void {
    this.processes();
    if (!this.#hasExited) sendSignal(-this.#pid, 'SIGINT');
  }

  /** `kill <pid>`: only `pnpm dev` itself gets the signal and has to pass it on. */
  terminate(): void {
    this.processes();
    if (!this.#hasExited) sendSignal(this.#pid, 'SIGTERM');
  }

  async waitForExit(timeoutMs: number): Promise<CommandResult> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(
        () => reject(new Error(`"pnpm dev" is still running after ${timeoutMs} ms:\n${this.#outputTail()}`)),
        timeoutMs,
      );
    });
    try {
      return await Promise.race([this.exited, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** What is left on the machine after `pnpm dev` has ended. */
  async leftovers(ownPorts: readonly number[] = Object.values(this.ports)): Promise<Leftovers> {
    const deadline = Date.now() + SETTLE_TIMEOUT_MS;
    for (;;) {
      const found: Leftovers = {
        processes: this.processes().map(({ pid, command }) => `${pid} ${command.slice(0, COMMAND_PREVIEW_LENGTH)}`),
        containers: projectContainers(this.project),
        ports: await takenPorts(ownPorts),
      };
      const isClean = found.processes.length + found.containers.length + found.ports.length === 0;
      if (isClean || Date.now() >= deadline) return found;
      await sleep(CLEANUP_PAUSE_MS);
    }
  }

  /** Processes whose clock was really moved, see `nodeClockOffsetMs`. */
  pidsWithShiftedClock(): number[] {
    return this.#shiftedClock?.shiftedPids() ?? [];
  }

  volumes(): string[] {
    return projectVolumes(this.project);
  }

  /** Removes everything this system started, however broken its own shutdown is. Safe to call more than once. */
  destroy(): void {
    this.#shiftedClock?.remove();
    for (let attempt = 1; attempt <= CLEANUP_ATTEMPTS; attempt += 1) {
      for (const { pid } of this.processes()) sendSignal(pid, 'SIGKILL');
      removeProject(this.project);
      // A container may still appear if the Docker engine was creating it when its client was killed.
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, CLEANUP_PAUSE_MS);
      const isClean =
        this.processes().length === 0 &&
        projectContainers(this.project).length === 0 &&
        projectVolumes(this.project).length === 0;
      if (isClean) {
        rmSync(this.#temporaryDirectory, { recursive: true, force: true });
        liveSystems.delete(this);
        return;
      }
    }
    throw new Error(`Could not clean up Docker project ${this.project}, remove it by hand`);
  }

  /** Scenarios write to the database, so they must be sure it is not the developer's one. */
  #assertIsolated(): void {
    const own = projectVolumes(this.project);
    const foreign = mountedVolumes(this.databaseContainer).filter((volume) => !own.includes(volume));
    if (foreign.length > 0) {
      throw new Error(`The database uses volumes outside of project ${this.project}: ${foreign.join(', ')}`);
    }
  }

  #outputTail(): string {
    return this.#output.slice(-OUTPUT_TAIL_LENGTH);
  }
}

const liveSystems = new Set<DevSystem>();

// The last resort for a worker that ends without its teardown, for example after a second Ctrl+C.
process.on('exit', () => {
  for (const system of liveSystems) system.destroy();
});

export async function startSystem(options: LaunchOptions): Promise<DevSystem> {
  const system = new DevSystem(options);
  try {
    await system.waitUntilReady();
    return system;
  } catch (error) {
    system.destroy();
    throw error;
  }
}
