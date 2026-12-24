import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { test as base } from '@playwright/test';

import { createCheckout } from './checkout.js';
import { type CommandResult, run, runSync } from './commands.js';
import { packageEntry } from './sources.js';
import { cleanEnvironment } from './system.js';

const PREPARE_TIMEOUT_MS = 180_000;
const COMMAND_TIMEOUT_MS = 180_000;
const BASE = 'main';
const CHANGE = 'change';

/** Isolates git from the settings, hooks and signing keys of the person who runs the scenarios. */
const GIT_ENVIRONMENT = {
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Scenario',
  GIT_AUTHOR_EMAIL: 'scenario@example.invalid',
  GIT_COMMITTER_NAME: 'Scenario',
  GIT_COMMITTER_EMAIL: 'scenario@example.invalid',
};

/** New content, an edit of the current content, or null to delete the file. */
export type FileChange = string | null | ((current: string) => string);
export type Changes = Readonly<Record<string, FileChange>>;

/**
 * Files that every scenario can count on. The real scenarios and tickets of stage 1 are left out of the clone: the
 * checks run scenarios, and with the real ones they would start this very suite again.
 */
export const PROBE = {
  resolvedTicket: '.scratch/probe/issues/01-resolved-ticket.md',
  openTicket: '.scratch/probe/issues/02-open-ticket.md',
  laterTicket: '.scratch/probe/issues/03-later-ticket.md',
  resolvedScenario: 'scenarios/probe/01-resolved/value.spec.ts',
  openScenario: 'scenarios/probe/02-open/value.spec.ts',
  laterScenario: 'scenarios/probe/03-later/value.spec.ts',
  /** Code files that the scenarios above look at. */
  resolvedValue: 'apps/server/scenario-value-01.txt',
  openValue: 'apps/server/scenario-value-02.txt',
  laterValue: 'apps/server/scenario-value-03.txt',
} as const;

export const DONE = 'done\n';
const NOT_DONE = 'not done\n';

const ALL_TICKED = 2;

/** A ticket with two criteria. A resolved one has both of them ticked, unless the scenario says otherwise. */
export function ticketText(status: string, ticked = status === 'resolved' ? ALL_TICKED : 0, note = ''): string {
  const mark = (criterion: number) => (criterion <= ticked ? '[x]' : '[ ]');
  return [
    '# Пробный тикет',
    '',
    '**What to build:** Пробная возможность.',
    '',
    `**Status:** ${status}`,
    '',
    `- ${mark(1)} Первый критерий`,
    `- ${mark(2)} Второй критерий`,
    '',
    ...(note === '' ? [] : [note, '']),
  ].join('\n');
}

/** A scenario that passes once the code file says "done". Needs neither a browser nor a running system. */
export function scenarioText(valueFile: string, expected = DONE): string {
  return [
    `import { readFileSync } from 'node:fs';`,
    ``,
    `import { expect, test } from '@playwright/test';`,
    ``,
    `test('the value is ready', () => {`,
    `  expect(readFileSync('${valueFile}', 'utf8')).toBe(${JSON.stringify(expected)});`,
    `});`,
    ``,
  ].join('\n');
}

const PROBE_CODE = `export function repeatTwice(text: string): string {\n  return text + text;\n}\n`;
const PROBE_TEST = [
  `import { expect, test } from 'vitest';`,
  ``,
  `import { repeatTwice } from './scenario-probe.ts';`,
  ``,
  `test('should repeat the text twice', () => {`,
  `  expect(repeatTwice('ab')).toBe('abab');`,
  `});`,
  ``,
].join('\n');

/** A temporary clone with real git history: branch `main` and, on top of it, branch `change`. */
export class Sandbox {
  readonly directory: string;
  /** A function in `packages/domain` with a unit test next to it. */
  readonly probeCode: string;
  readonly probeTest: string;
  /** What other packages see of `packages/domain`. It exports the function too, so the function is code in use. */
  readonly domainEntry: string;
  #start = '';

  constructor(directory: string) {
    this.directory = directory;
    this.domainEntry = packageEntry(directory, 'packages/domain');
    const domainSources = dirname(this.domainEntry);
    this.probeCode = `${domainSources}/scenario-probe.ts`;
    this.probeTest = `${domainSources}/scenario-probe.test.ts`;
  }

  async prepare(): Promise<void> {
    rmSync(join(this.directory, 'scenarios/stage-1'), { recursive: true, force: true });
    rmSync(join(this.directory, '.scratch/stage-1/issues'), { recursive: true, force: true });
    this.write({
      [PROBE.resolvedTicket]: ticketText('resolved'),
      [PROBE.openTicket]: ticketText('ready-for-agent'),
      [PROBE.laterTicket]: ticketText('ready-for-agent'),
      [PROBE.resolvedScenario]: scenarioText(PROBE.resolvedValue),
      [PROBE.openScenario]: scenarioText(PROBE.openValue),
      [PROBE.laterScenario]: scenarioText(PROBE.laterValue),
      [PROBE.resolvedValue]: DONE,
      [PROBE.openValue]: NOT_DONE,
      [PROBE.laterValue]: NOT_DONE,
      [this.probeCode]: PROBE_CODE,
      [this.probeTest]: PROBE_TEST,
      [this.domainEntry]: (current) => `${current}\nexport { repeatTwice } from './scenario-probe.ts';\n`,
    });
    this.git('init', '--quiet', `--initial-branch=${BASE}`);
    this.#commit('chore: prepare the base', {});
    this.#start = this.git('rev-parse', 'HEAD');
    const install = await this.run('pnpm', 'install');
    if (install.exitCode !== 0) throw new Error(`Could not install dependencies:\n${install.output}`);
  }

  /** Forgets everything the previous scenario did, also in files that git ignores. Installed dependencies stay. */
  reset(): void {
    this.git('switch', '--quiet', '--force-create', BASE, '--discard-changes', this.#start);
    this.git('clean', '--quiet', '-d', '-x', '--force', '--exclude=node_modules');
    if (this.git('branch', '--list', CHANGE) !== '') this.git('branch', '--quiet', '-D', CHANGE);
  }

  read(file: string): string {
    return readFileSync(join(this.directory, file), 'utf8');
  }

  trackedFiles(): string[] {
    return this.git('ls-files', '-z').split('\0').filter((file) => file !== '');
  }

  write(changes: Changes): void {
    for (const [file, change] of Object.entries(changes)) {
      const path = join(this.directory, file);
      if (change === null) {
        rmSync(path);
        continue;
      }
      const content = typeof change === 'string' ? change : change(readFileSync(path, 'utf8'));
      if (existsSync(path) && readFileSync(path, 'utf8') === content) {
        throw new Error(`The scenario did not change ${file}, so it would prove nothing`);
      }
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, content);
    }
  }

  /** Commits to `main`, also after the change has branched off. */
  commitToMain(changes: Changes): void {
    const current = this.git('branch', '--show-current');
    this.git('switch', '--quiet', BASE);
    this.write(changes);
    this.#commit('chore: move main forward', changes);
    this.git('switch', '--quiet', current);
  }

  /** Commits to the change, which branches off `main` on the first call and stays checked out. */
  commitToChange(changes: Changes): void {
    const exists = this.git('branch', '--list', CHANGE) !== '';
    this.git('switch', '--quiet', ...(exists ? [] : ['--create']), CHANGE);
    this.write(changes);
    this.#commit('feat: change something', changes);
  }

  run(command: string, ...args: string[]): Promise<CommandResult> {
    return this.runWith({}, command, ...args);
  }

  runWith(variables: NodeJS.ProcessEnv, command: string, ...args: string[]): Promise<CommandResult> {
    // Node exits with 1 if the script is missing, and that must not look like a check that has caught something.
    const [script = ''] = args;
    if (script.startsWith('checks/') && !existsSync(join(this.directory, script))) {
      throw new Error(`There is no ${script} in the repository`);
    }
    return run(command, args, {
      cwd: this.directory,
      env: { ...this.#environment(), ...variables },
      timeoutMs: COMMAND_TIMEOUT_MS,
    });
  }

  git(...args: string[]): string {
    return runSync('git', ['-C', this.directory, ...args], this.#environment()).trim();
  }

  /** Without GIT_DIR and the like: started from a git hook, they would lead to the real repository. */
  #environment(): NodeJS.ProcessEnv {
    return { ...cleanEnvironment(), ...GIT_ENVIRONMENT };
  }

  #commit(message: string, changes: Changes): void {
    this.git('add', '--all');
    const tracked = new Set(this.trackedFiles());
    const hidden = Object.keys(changes).filter((file) => changes[file] !== null && !tracked.has(file));
    if (hidden.length > 0) throw new Error(`git does not see ${hidden.join(', ')}: .gitignore hides them from the change`);
    this.git('commit', '--quiet', '--message', message);
  }
}

interface TestFixtures {
  /** The clone of the worker in its initial state. */
  readonly sandbox: Sandbox;
}

interface WorkerFixtures {
  readonly preparedSandbox: Sandbox;
}

export const test = base.extend<TestFixtures, WorkerFixtures>({
  preparedSandbox: [
    async ({}, use) => {
      const checkout = createCheckout();
      try {
        const sandbox = new Sandbox(checkout.directory);
        await sandbox.prepare();
        await use(sandbox);
      } finally {
        checkout.remove();
      }
    },
    { scope: 'worker', timeout: PREPARE_TIMEOUT_MS },
  ],
  sandbox: async ({ preparedSandbox }, use) => {
    preparedSandbox.reset();
    await use(preparedSandbox);
  },
});

export { expect } from '@playwright/test';
