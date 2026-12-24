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
 * Side effects: none, the workflow sends the status. Safe to repeat. Reads the change through git and never runs it. Needs no installed
 *   packages.
 *
 * Usage:
 *   node checks/verdict.ts --base origin/main --head <commit> --checks-result success --protected-exit-code 0 \
 *     --bases '["main"]' < offenders
 *
 * Related: .github/workflows/verdict.yml, checks/README.md
 */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { FAILED, PASSED, requireOption, runCheck } from './support/cli.ts';
import { filesChangedBetween, findBranchPoint, git, resolveCommit, treeOfCommit } from './support/git.ts';
import { isTicket } from './support/protection.ts';
import { type ScenarioFolder, sortScenarios } from './support/scenario-folders.ts';
import { isResolved } from './support/ticket-text.ts';
import type { Tree } from './support/tree.ts';
import { decideVerdict, type Findings } from './support/verdict.ts';

const MAIN = 'refs/remotes/origin/main';
const STANDARD_INPUT = 0;
const TICKET_NAME = /^\.scratch\/([^/]+)\/issues\/(\d+)-/;

/** Identifies the content of `.github` in a version, or nothing if there is no such version or folder. */
function rulesOf(version: string): string | undefined {
  try {
    return git('rev-parse', '--verify', '--quiet', '--end-of-options', `${version}:.github`).trim();
  } catch {
    // For example the branch is already deleted. The caller treats it as one that cannot be trusted.
    return undefined;
  }
}

/**
 * GitHub takes the workflow of a pull request from the merge with its base, so a base could bring checks of its own.
 * Sometimes it does not say what the base is. Then at least the change itself must not bring any.
 */
function findDistrustedBases(bases: unknown, head: string): string[] {
  const rules = rulesOf(MAIN);
  const isTrusted = (version: string): boolean => rules !== undefined && rulesOf(version) === rules;
  if (!Array.isArray(bases) || bases.length === 0) return isTrusted(head) ? [] : ['неизвестно какая'];
  return bases.map(String).filter((branch) => branch !== 'main' && !isTrusted(`refs/remotes/origin/${branch}`));
}

function readProtectedFiles(exitCode: string): Findings['protectedFiles'] {
  if (exitCode === String(PASSED)) return 'clean';
  return exitCode === String(FAILED) ? 'offended' : 'unknown';
}

function findTouchedTickets(base: string, head: string, change: Tree): Findings['touchedTickets'] {
  return filesChangedBetween(findBranchPoint(base, head), head).flatMap(({ path, status }) => {
    const [, feature, number] = TICKET_NAME.exec(path) ?? [];
    if (!isTicket(path) || !feature || !number || status === 'deleted') return [];
    return [{ name: `${feature}/${number}`, isResolved: isResolved(change.read(path)) }];
  });
}

await runCheck(() => {
  const { values } = parseArgs({
    options: {
      base: { type: 'string' },
      head: { type: 'string' },
      'checks-result': { type: 'string' },
      'protected-exit-code': { type: 'string' },
      bases: { type: 'string' },
    },
  });
  const base = resolveCommit(requireOption(values.base, 'base'));
  const head = resolveCommit(requireOption(values.head, 'head'));
  const change = treeOfCommit(head);
  const touchedTickets = findTouchedTickets(base, head, change);
  const isTouched = ({ feature, ticket }: ScenarioFolder): boolean =>
    touchedTickets.some(({ name }) => name === `${feature}/${ticket}`);

  const verdict = decideVerdict({
    checksResult: values['checks-result'] ?? '',
    protectedFiles: readProtectedFiles(requireOption(values['protected-exit-code'], 'protected-exit-code')),
    offenders: readFileSync(STANDARD_INPUT, 'utf8').split('\n').filter((path) => path !== ''),
    distrustedBases: findDistrustedBases(JSON.parse(values.bases ?? '[]'), head),
    touchedTickets,
    waitingCount: sortScenarios(change, [change, treeOfCommit(base)]).waiting.filter((folder) => !isTouched(folder)).length,
  });
  console.log(JSON.stringify(verdict));
  return PASSED;
});
