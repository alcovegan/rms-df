/**
 * Script: calculations on numbers that the author of the code cannot see.
 *
 * Created: 2026-12-24
 * Status: active
 *
 * Purpose: checks the calculations of `packages/domain` against numbers from a folder outside of the repository.
 * Why this exists: a calculation could be fitted to the numbers in the open tests, see .scratch/technology/spec.md, section 10.
 * When to use: before a calculation ticket is accepted, by the one who keeps the folder.
 * When not to use: on GitHub. The repository and its logs are public.
 * Inputs: a folder with `*.json` files and nothing else, outside of any git repository. One case in each file:
 *   { "scenario": "S3", "calculation": "round-money", "input": { "amount": "1.005" }, "expected": { "rounded": "1.01" } }
 *   Names of calculations are in packages/domain/src/calculations.ts.
 * Outputs: ids of the failed scenarios on stdout, one per line, and how many numbers were read on stderr. Exit code 0 all
 *   passed, 1 some failed, 2 the folder, a file in it or the calculations themselves cannot be used.
 * Side effects: none. Safe to repeat.
 * Safety: prints neither numbers nor names or contents of files nor reasons, whatever goes wrong.
 *
 * Usage:
 *   node checks/hidden-cases.ts --dir ~/rms-hidden-numbers
 *
 * Related: checks/README.md
 */
import { fork, spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { FAILED, PASSED, UsageError } from './support/cli.ts';
import { REPOSITORY_ROOT } from './support/git.ts';
import { type HiddenCase, isHiddenCase, type RunnerMessage } from './support/hidden-case.ts';

const CANNOT_BE_USED = 2;
const CASE_LIMIT_MS = 10_000;
const SCENARIO_ID = /^S\d+$/;
/** The Finder of a Mac puts it everywhere. */
const FILE_OF_FINDER = '.DS_Store';
const RUNNER = fileURLToPath(new URL('support/hidden-case-runner.ts', import.meta.url));

/** Any repository: subagents work in copies of this one, and a commit from any of them would publish the numbers. */
function isInsideRepository(folder: string): boolean {
  if (`${folder}/`.startsWith(`${realpathSync.native(REPOSITORY_ROOT)}/`)) return true;
  const { GIT_DIR: _directory, GIT_WORK_TREE: _tree, ...env } = process.env;
  const { stdout } = spawnSync('git', ['-C', folder, 'rev-parse', '--is-inside-work-tree'], { encoding: 'utf8', env });
  return stdout.trim() === 'true';
}

function findFolder(): string {
  const { values } = parseArgs({ options: { dir: { type: 'string' } } });
  if (!values.dir) throw new UsageError('не задана папка с числами, параметр --dir');
  const folder = realpathSync.native(values.dir);
  if (isInsideRepository(folder)) throw new UsageError('папка с числами должна лежать вне репозитория git');
  return folder;
}

function readCases(folder: string): HiddenCase[] {
  const entries = readdirSync(folder, { withFileTypes: true }).filter(({ name }) => name !== FILE_OF_FINDER);
  if (entries.length === 0) throw new UsageError('в папке нет файлов с числами');
  return entries.map((entry) => {
    // A number that is silently left out would look like a number that has passed.
    if (!entry.isFile() || !entry.name.endsWith('.json')) throw new UsageError('в папке должны быть только файлы *.json');
    const content: unknown = JSON.parse(readFileSync(join(folder, entry.name), 'utf8'));
    if (!isHiddenCase(content)) throw new UsageError('в одном из файлов не хватает полей');
    return content;
  });
}

function hasPassed(hiddenCase: HiddenCase): Promise<boolean> {
  const runner = fork(RUNNER, { stdio: ['ignore', 'ignore', 'ignore', 'ipc'], timeout: CASE_LIMIT_MS, killSignal: 'SIGKILL' });
  let isReady = false;
  let isPassed = false;
  runner.on('message', (message: RunnerMessage) => {
    if (message === 'ready') {
      isReady = true;
      // The calculation may end the process at any moment. Then there is no answer, and the case has failed.
      runner.send(hiddenCase, () => undefined);
    }
    isPassed ||= message === 'passed';
  });
  return new Promise((resolve, reject) => {
    runner.once('error', reject);
    runner.once('close', () => {
      if (isReady) resolve(isPassed);
      else reject(new UsageError('расчёты не запускаются. Проверьте, что пройдены pnpm install и pnpm typecheck'));
    });
  });
}

try {
  const cases = readCases(findFolder());
  // The id comes from a file as well. Anything but an id could carry a number.
  const failed = new Set<string>();
  for (const hiddenCase of cases) {
    if (!(await hasPassed(hiddenCase))) failed.add(SCENARIO_ID.test(hiddenCase.scenario) ? hiddenCase.scenario : '?');
  }
  console.error(`Прочитано чисел: ${cases.length}`);
  for (const id of failed) console.log(id);
  process.exitCode = failed.size === 0 ? PASSED : FAILED;
} catch (error) {
  // Only our own words: a message of Node would show the path or a piece of the file.
  console.error(`Ошибка: ${error instanceof UsageError ? error.message : 'папка или файл с числами не читается'}.`);
  process.exitCode = CANNOT_BE_USED;
}
