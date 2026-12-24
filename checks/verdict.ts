/**
 * Script: decides the commit status "checks", which a change needs to be merged.
 *
 * Created: 2026-12-24
 * Status: active
 *
 * Purpose: puts together the result of the workflow `checks` and of checks/protected-files.ts.
 * Context: runs only on GitHub in verdict.yml, from `main`. A change can edit its own checks.yml, but not this judge.
 * When not to use: by hand, there is no workflow to judge. Run checks/protected-files.ts instead.
 * Inputs: options below; the offending files on stdin, one per line; branches in git.
 *   --bases is the JSON list of branches that pull requests with this commit are opened into.
 * Outputs: JSON `{ "state": "success" | "failure", "description": "…" }` on stdout. Exit code 0 if it could decide.
 * Side effects: none, the workflow sends the status. Reads the change through git and never runs it. Needs no installed
 *   packages.
 *
 * Usage:
 *   node checks/verdict.ts --head <commit> --checks-result success --protected-exit-code 0 --bases '["main"]' < offenders
 *
 * Related: .github/workflows/verdict.yml, checks/README.md
 */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { FAILED, PASSED, requireOption, runCheck } from './support/cli.ts';
import { git, resolveCommit, treeOfCommit } from './support/git.ts';
import { sortScenarios } from './support/scenario-folders.ts';
import { decideVerdict, type Findings } from './support/verdict.ts';

const MAIN = 'main';
const STANDARD_INPUT = 0;

/** Identifies the content of `.github` in a branch, or nothing if there is no such branch or folder. */
function rulesOf(branch: string): string | undefined {
  try {
    return git('rev-parse', '--verify', '--quiet', '--end-of-options', `refs/remotes/origin/${branch}:.github`).trim();
  } catch {
    // The branch is already deleted. The caller treats it as one that cannot be trusted.
    return undefined;
  }
}

/** GitHub takes the workflow of a pull request from the merge with its base, so a base could bring checks of its own. */
function findDistrustedBases(bases: unknown): string[] {
  if (!Array.isArray(bases)) return [];
  const rules = rulesOf(MAIN);
  return bases.map(String).filter((branch) => branch !== MAIN && (rules === undefined || rulesOf(branch) !== rules));
}

function readProtectedFiles(exitCode: string): Findings['protectedFiles'] {
  if (exitCode === String(PASSED)) return 'clean';
  return exitCode === String(FAILED) ? 'offended' : 'unknown';
}

await runCheck(() => {
  const { values } = parseArgs({
    options: {
      head: { type: 'string' },
      'checks-result': { type: 'string' },
      'protected-exit-code': { type: 'string' },
      bases: { type: 'string' },
    },
  });
  const change = treeOfCommit(resolveCommit(requireOption(values.head, 'head')));
  const main = treeOfCommit(resolveCommit(`refs/remotes/origin/${MAIN}`));
  const bases: unknown = JSON.parse(values.bases ?? '[]');

  const verdict = decideVerdict({
    checksResult: values['checks-result'] ?? '',
    protectedFiles: readProtectedFiles(requireOption(values['protected-exit-code'], 'protected-exit-code')),
    offenders: readFileSync(STANDARD_INPUT, 'utf8').split('\n').filter((path) => path !== ''),
    distrustedBases: findDistrustedBases(bases),
    waitingTickets: sortScenarios(change, [change, main]).waiting.map(({ ticket }) => ticket),
  });
  console.log(JSON.stringify(verdict));
  return PASSED;
});
