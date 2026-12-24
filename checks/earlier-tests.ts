/**
 * Script: the tests of `main` against the code of the change.
 *
 * Created: 2026-12-24
 * Status: active
 *
 * Purpose: a change that breaks something and adjusts the test to it must not pass.
 * How: makes a temporary copy of the committed change, puts the unit tests, the scenarios and their configs from the
 *   base over it, and runs them there. Configs of Vitest, Vite and Playwright that the change adds are left out.
 * When to use: GitHub runs it for every change. By hand before a pull request.
 * When not to use: for new tests, `node checks/unit-tests.ts` runs them.
 * Inputs: the last commit and the base in git, installed packages. Uncommitted edits are not looked at.
 * Outputs: reports of Vitest and Playwright, exit code 0 or 1, 2 for wrong usage.
 * Side effects: a git worktree in the temporary folder, removed at the end, also after Ctrl+C. Safe to repeat.
 *   An interrupted run may leave an empty `rms-earlier-tests-*` folder behind: Playwright writes there for one more moment.
 *   After `kill -9`: delete `rms-earlier-tests-*` in the temporary folder and run `git worktree prune`.
 *
 * Usage:
 *   node checks/earlier-tests.ts --base main
 *   node checks/earlier-tests.ts --base main --only-edited-scenarios   scenarios that the change has not touched are left
 *                                                                      to checks/scenarios.ts, it runs the same files
 *
 * Related: docs/conventions.md (how to retire an outdated test), checks/scenarios.ts
 */
import { posix } from 'node:path';
import { parseArgs } from 'node:util';

import { FAILED, PASSED, requireOption, runCheck } from './support/cli.ts';
import { filesChangedBetween, resolveCommit, type Tree, treeOfCommit } from './support/git.ts';
import { runScenarios } from './support/run-scenarios.ts';
import { sortScenarios } from './support/scenario-folders.ts';
import { isUnitTest } from './support/source-files.ts';
import { createTemporaryCopy, type TemporaryCopy } from './support/temporary-copy.ts';
import { runTool } from './support/tools.ts';

/** They decide which tests are run and how. Without a config of its own Vitest reads the one of Vite. */
const TEST_CONFIG = /^(vitest|vite|playwright)[^/]*\.config\.[^/]+$|^vitest\./;
const COMPILER_CONFIG = /^tsconfig[^/]*\.json$/;
const SNAPSHOT = /(^|\/)__snapshots__\//;

function isScenarioFile(path: string): boolean {
  return path.startsWith('scenarios/') || path === 'playwright.config.ts';
}

function isTestFile(path: string): boolean {
  return isUnitTest(path) || SNAPSHOT.test(path) || isScenarioFile(path) || TEST_CONFIG.test(posix.basename(path));
}

function belongsToTests(path: string): boolean {
  return isTestFile(path) || COMPILER_CONFIG.test(posix.basename(path));
}

/** The config of Vite also builds the interface, so there the change is right, unless it is the first one. */
function isTakenFromBase(path: string): boolean {
  return belongsToTests(path) && !posix.basename(path).startsWith('vite.');
}

/** A new program may need its config of Vite to start, and there are no earlier tests in its folder. */
function isConfigOfNewProgram(path: string, base: Tree): boolean {
  const folder = `${posix.dirname(path)}/`;
  return posix.basename(path).startsWith('vite.') && folder !== './' && ![...base.files].some((file) => file.startsWith(folder));
}

function putEarlierTestsOver(copy: TemporaryCopy, change: Tree, base: Tree, baseCommit: string): void {
  const added = [...change.files].filter((path) => isTestFile(path) && !base.files.has(path));
  copy.delete(added.filter((path) => !isConfigOfNewProgram(path, base)));
  copy.restore([...base.files].filter(isTakenFromBase), baseCommit);
}

await runCheck(async () => {
  const { values } = parseArgs({
    options: { base: { type: 'string' }, 'only-edited-scenarios': { type: 'boolean' } },
  });
  const baseCommit = resolveCommit(requireOption(values.base, 'base'));
  const head = resolveCommit('HEAD');
  const base = treeOfCommit(baseCommit);
  const change = treeOfCommit(head);

  // A new file changes nothing for the earlier tests.
  const edited = filesChangedBetween(baseCommit, head).filter(({ path, status }) => status !== 'added' && isTakenFromBase(path));
  if (edited.length > 0) console.log('Изменение правит прежние тесты и их настройки, здесь они берутся в прежнем виде:');
  for (const { path, status } of edited) console.log(`  ${status === 'deleted' ? 'удалён' : 'изменён'} ${path}`);

  const areScenariosEdited = edited.some(({ path }) => isScenarioFile(path));
  const isLeftToScenarios = values['only-edited-scenarios'] === true && !areScenariosEdited;
  const scenarios = isLeftToScenarios ? [] : sortScenarios(base, [base, change]).inForce;
  const hasUnitTests = [...base.files].some(isUnitTest);
  if (!hasUnitTests && scenarios.length === 0) {
    console.log('Прежних тестов нет.');
    return PASSED;
  }

  const copy = createTemporaryCopy(head);
  try {
    putEarlierTestsOver(copy, change, base, baseCommit);
    const cwd = copy.directory;
    const unitTests = hasUnitTests ? await runTool(['vitest', 'vitest'], ['run'], { cwd }) : PASSED;
    const accepted = await runScenarios(scenarios, [], { cwd });
    return unitTests === PASSED && accepted === PASSED ? PASSED : FAILED;
  } finally {
    copy.remove();
  }
});
