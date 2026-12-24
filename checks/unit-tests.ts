/**
 * Script: unit tests, "pnpm test".
 *
 * Created: 2026-12-24
 * Status: active
 *
 * Purpose: runs Vitest, and makes sure that every test file has really been run and no test is skipped.
 * Why not just `vitest run`: a config of a new package may leave its tests out, and a skipped test still looks green.
 * When to use: before a commit; GitHub runs it for every change.
 * When not to use: while working on one file, `pnpm exec vitest <name>` is faster.
 * Inputs: the files on the disk, and names of tests to run only some of them.
 * Outputs: the report of Vitest, exit code 0 or 1.
 * Side effects: a temporary file, removed at the end. Safe to repeat.
 *
 * Usage:
 *   node checks/unit-tests.ts
 *   node checks/unit-tests.ts rounding
 *
 * Related: vitest.config.ts, checks/README.md, checks/earlier-tests.ts
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

import { FAILED, PASSED, runCheck } from './support/cli.ts';
import { REPOSITORY_ROOT } from './support/git.ts';
import { isUnitTest } from './support/source-files.ts';
import { runTool } from './support/tools.ts';
import { workingTree } from './support/working-tree.ts';

/** The part of Vitest's JSON report that is needed here. */
interface Report {
  readonly testResults: readonly {
    readonly name: string;
    readonly assertionResults: readonly { readonly status: string; readonly fullName: string }[];
  }[];
}

const RUN_STATUSES = new Set(['passed', 'failed']);

function findProblems({ testResults }: Report): string[] {
  const started = new Set(testResults.map(({ name }) => relative(REPOSITORY_ROOT, name)));
  const forgotten = [...workingTree().files].filter((path) => isUnitTest(path) && !started.has(path));
  const skipped = testResults.flatMap(({ name, assertionResults }) =>
    assertionResults
      .filter(({ status }) => !RUN_STATUSES.has(status))
      .map(({ fullName }) => `${relative(REPOSITORY_ROOT, name)}: тест пропущен: ${fullName}`),
  );
  return [...forgotten.map((path) => `${path}: этот файл с тестами не запускается`), ...skipped];
}

await runCheck(async () => {
  const names = process.argv.slice(2);
  const folder = mkdtempSync(join(tmpdir(), 'rms-unit-tests-'));
  try {
    const reportFile = join(folder, 'report.json');
    const tested = await runTool(
      ['vitest', 'vitest'],
      [
        'run',
        '--config=vitest.config.ts',
        '--allowOnly=false',
        '--reporter=default',
        '--reporter=json',
        `--outputFile.json=${reportFile}`,
        ...names,
      ],
    );
    if (tested !== PASSED || names.length > 0) return tested;

    const problems = findProblems(JSON.parse(readFileSync(reportFile, 'utf8')) as Report);
    for (const problem of problems) console.error(problem);
    return problems.length === 0 ? PASSED : FAILED;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
