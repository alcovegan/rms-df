/**
 * Script: the tests of `main` against the code of the change.
 *
 * Created: 2026-12-24
 * Last updated: 2026-12-30
 * Status: active
 *
 * Purpose: a change that breaks something and adjusts the test to it must not pass.
 * Why this exists: nobody reads the code, so nobody would see that a test was adjusted. .scratch/technology/spec.md, 10.
 * How: makes a temporary copy of the committed change, puts the unit tests with their data and helpers, the scenarios and
 *   their configs from the base over it, and runs them there. Files of tests that the change adds are left out.
 *   A change without code is not judged: it cannot break anything, and otherwise a wrong test on a red `main` could never be
 *   repaired. Its edits of the tests and the failures are only listed.
 * When to use: GitHub runs it for every change. By hand before a pull request.
 * When not to use: for new tests, `node checks/unit-tests.ts` runs them.
 * Inputs: the last commit and the base in git, installed packages. Uncommitted edits are not looked at.
 * Outputs: reports of Vitest and Playwright, exit code 0 or 1, 2 for wrong usage, 130 if stopped.
 * Side effects: a git worktree in the temporary folder, removed at the end, also after Ctrl+C. Safe to repeat.
 *   An interrupted run may leave an empty `rms-earlier-tests-*` folder behind: Playwright writes there for one more moment.
 *   After `kill -9`: delete `rms-earlier-tests-*` in the temporary folder and run `git worktree prune`.
 *
 * Usage:
 *   node checks/earlier-tests.ts --base main
 *   node checks/earlier-tests.ts --base main --only-edited-scenarios   scenarios that the change has not touched are left
 *                                                                      to checks/scenarios.ts, it runs the same files
 *   node checks/earlier-tests.ts --base main --shard 2/4               one part of the scenarios. Every part has to pass.
 *                                                                      The unit tests are in the first one
 *
 * Related: docs/conventions.md (how to retire an outdated test), checks/scenarios.ts
 */
import { posix } from 'node:path';
import { parseArgs } from 'node:util';

import { FAILED, PASSED, requireOption, runCheck } from './support/cli.ts';
import { isTestFile, isUnitTest } from './support/file-names.ts';
import { filesChangedBetween, findBranchPoint, resolveCommit, treeOfCommit } from './support/git.ts';
import { hasCode } from './support/protection.ts';
import { runScenarios, runUnitTests, type TestRun } from './support/run-tests.ts';
import { sortScenarios } from './support/scenario-folders.ts';
import { createTemporaryCopy, type TemporaryCopy } from './support/temporary-copy.ts';
import type { ChangedFile, Tree } from './support/tree.ts';

/** They decide which tests are run and how. Without a config of its own Vitest reads the one of Vite. */
const TEST_CONFIG = /^(vitest|vite|playwright)[^/]*\.config\.[^/]+$|^vitest\./;
const COMPILER_CONFIG = /^tsconfig[^/]*\.json$/;
const FIRST_PART = /^1\//;

function isScenarioFile(path: string): boolean {
  return path.startsWith('scenarios/') || path === 'playwright.config.ts';
}

function decidesAboutTests(path: string): boolean {
  return isTestFile(path) || isScenarioFile(path) || TEST_CONFIG.test(posix.basename(path));
}

/** The config of Vite also builds the interface, so there the change is right, unless it is the first one. */
function isTakenFromBase(path: string): boolean {
  const name = posix.basename(path);
  return (decidesAboutTests(path) || COMPILER_CONFIG.test(name)) && !name.startsWith('vite.');
}

/** A new program may need its config of Vite to start, and there are no earlier tests in its folder. */
function isConfigOfNewProgram(path: string, base: Tree): boolean {
  const folder = `${posix.dirname(path)}/`;
  return posix.basename(path).startsWith('vite.') && folder !== './' && ![...base.files].some((file) => file.startsWith(folder));
}

function putEarlierTestsOver(copy: TemporaryCopy, change: Tree, base: Tree, baseCommit: string): void {
  const added = [...change.files].filter((path) => decidesAboutTests(path) && !base.files.has(path));
  copy.delete(added.filter((path) => !isConfigOfNewProgram(path, base)));
  copy.restore([...base.files].filter(isTakenFromBase), baseCommit);
}

function printEdited(edited: readonly ChangedFile[]): void {
  if (edited.length === 0) return;
  console.log('Изменение правит прежние тесты и их настройки, здесь они берутся в прежнем виде:');
  for (const { path, status } of edited) console.log(`  ${status === 'deleted' ? 'удалён' : 'изменён'} ${path}`);
}

function printFailed(runs: readonly TestRun[]): void {
  const failed = runs.flatMap(({ outcomes }) => outcomes.filter(({ result }) => result === 'failed'));
  if (failed.length === 0) return;
  console.log('Прежние тесты, которые не проходят:');
  for (const { file, name } of failed) console.log(`  ${file}: ${name}`);
}

await runCheck(async () => {
  const { values } = parseArgs({
    options: { base: { type: 'string' }, 'only-edited-scenarios': { type: 'boolean' }, shard: { type: 'string' } },
  });
  const baseCommit = resolveCommit(requireOption(values.base, 'base'));
  const head = resolveCommit('HEAD');
  const base = treeOfCommit(baseCommit);
  const change = treeOfCommit(head);
  const branchPoint = findBranchPoint(baseCommit, head);
  const isJudged = hasCode(filesChangedBetween(branchPoint, head), treeOfCommit(branchPoint));

  // A new file changes nothing for the earlier tests.
  const edited = filesChangedBetween(baseCommit, head).filter(({ path, status }) => status !== 'added' && isTakenFromBase(path));
  printEdited(edited);

  const areScenariosEdited = edited.some(({ path }) => isScenarioFile(path));
  const isLeftToScenarios = values['only-edited-scenarios'] === true && !areScenariosEdited;
  const scenarios = isLeftToScenarios ? [] : sortScenarios(base, [base, change]).inForce;
  const isFirstPart = values.shard === undefined || FIRST_PART.test(values.shard);
  const runsUnitTests = isFirstPart && [...base.files].some(isUnitTest);
  if (!runsUnitTests && scenarios.length === 0) {
    console.log(isFirstPart ? 'Прежних тестов нет.' : 'Для этой части прежних тестов нет.');
    return PASSED;
  }

  const copy = createTemporaryCopy(head);
  try {
    putEarlierTestsOver(copy, change, base, baseCommit);
    const runs: TestRun[] = [];
    if (runsUnitTests) runs.push(await runUnitTests([], copy.directory));
    runs.push(await runScenarios(scenarios, { cwd: copy.directory, shard: values.shard }));

    printFailed(runs);
    if (!isJudged) {
      console.log('В изменении нет кода, поэтому прежние тесты его не останавливают.');
      return PASSED;
    }
    return runs.every(({ exitCode }) => exitCode === PASSED) ? PASSED : FAILED;
  } finally {
    copy.remove();
  }
});
