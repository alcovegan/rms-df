/**
 * Script: unit tests, "pnpm test".
 *
 * Created: 2026-12-24
 * Status: active
 *
 * Purpose: runs Vitest, and makes sure that every test file, wherever it is, has been run, and that no test is skipped or
 *   allowed to fail.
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
import { FAILED, PASSED, runCheck } from './support/cli.ts';
import { isUnitTest } from './support/file-names.ts';
import { judgeRun, runUnitTests } from './support/run-tests.ts';
import { workingTree } from './support/working-tree.ts';

await runCheck(async () => {
  const names = process.argv.slice(2);
  const run = await runUnitTests(names);
  const result = judgeRun(run);
  if (names.length > 0) return result;

  const started = new Set(run.outcomes.map(({ file }) => file));
  const forgotten = [...workingTree().files].filter((path) => isUnitTest(path) && !started.has(path));
  for (const path of forgotten) console.error(`${path}: тесты этого файла не запускаются`);
  return result === PASSED && forgotten.length > 0 ? FAILED : result;
});
