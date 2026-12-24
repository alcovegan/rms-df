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
 * Inputs: a folder with `*.json` files, one case in each:
 *   { "scenario": "S3", "calculation": "round-money", "input": { "amount": "1.005" }, "expected": { "rounded": "1.01" } }
 *   Names of calculations are in packages/domain/src/calculations.ts.
 * Outputs: ids of the failed scenarios, one per line. Exit code 0 all passed, 1 some failed, 2 the folder or a file in it
 *   cannot be used.
 * Side effects: none. Safe to repeat.
 * Safety: prints neither numbers nor names or contents of files nor reasons, whatever goes wrong.
 *
 * Usage:
 *   node checks/hidden-cases.ts --dir ~/rms-hidden-numbers
 *
 * Related: checks/README.md
 */
import { fork } from 'node:child_process';
import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { FAILED, PASSED, UsageError } from './support/cli.ts';
import { REPOSITORY_ROOT } from './support/git.ts';
import { type CaseReport, type HiddenCase, isHiddenCase } from './support/hidden-case.ts';

const CANNOT_BE_USED = 2;
const TIME_LIMIT_MS = 60_000;
const SCENARIO_ID = /^S\d+$/;
const RUNNER = fileURLToPath(new URL('support/hidden-case-runner.ts', import.meta.url));

function findFolder(): string {
  const { values } = parseArgs({ options: { dir: { type: 'string' } } });
  if (!values.dir) throw new UsageError('не задана папка с числами, параметр --dir');
  const folder = realpathSync.native(values.dir);
  if (`${folder}/`.startsWith(`${realpathSync.native(REPOSITORY_ROOT)}/`)) {
    throw new UsageError('папка с числами должна лежать вне репозитория');
  }
  return folder;
}

function readCases(folder: string): HiddenCase[] {
  const files = readdirSync(folder).filter((name) => name.endsWith('.json'));
  if (files.length === 0) throw new UsageError('в папке нет файлов с числами');
  return files.map((name) => {
    const content: unknown = JSON.parse(readFileSync(join(folder, name), 'utf8'));
    if (!isHiddenCase(content)) throw new UsageError('в одном из файлов не хватает полей');
    return content;
  });
}

function calculate(cases: readonly HiddenCase[]): Promise<ReadonlySet<number>> {
  const passed = new Set<number>();
  const runner = fork(RUNNER, { stdio: ['ignore', 'ignore', 'ignore', 'ipc'], timeout: TIME_LIMIT_MS, killSignal: 'SIGKILL' });
  runner.on('message', ({ index, hasPassed }: CaseReport) => {
    if (hasPassed) passed.add(index);
  });
  // If the runner cannot take the cases, it ends without reports, and all of them count as failed.
  runner.send(cases, () => undefined);
  return new Promise((resolve, reject) => {
    runner.once('error', reject);
    runner.once('close', () => resolve(passed));
  });
}

try {
  const cases = readCases(findFolder());
  const passed = await calculate(cases);
  const failed = cases.filter((_case, index) => !passed.has(index));
  // The id comes from a file as well. Anything but an id could carry a number.
  const ids = new Set(failed.map(({ scenario }) => (SCENARIO_ID.test(scenario) ? scenario : '?')));
  for (const id of ids) console.log(id);
  process.exitCode = ids.size === 0 ? PASSED : FAILED;
} catch (error) {
  // Only our own words: a message of Node would show the path or a piece of the file.
  console.error(`Ошибка: ${error instanceof UsageError ? error.message : 'папка или файл с числами не читается'}.`);
  process.exitCode = CANNOT_BE_USED;
}
