/**
 * Script: a change may not touch code and what checks the code at the same time.
 *
 * Created: 2026-12-24
 * Status: active
 *
 * Purpose: finds scenarios, checks, configs of the checks, specs and tickets that a change edits together with code, and
 *   resolved tickets that it opens again.
 * Why this exists: nobody reads the code, so an agent must not be able to adjust a check to it unnoticed.
 * When to use: GitHub runs it from `main` in verdict.yml. By hand before a pull request.
 * When not to use: it does not say whether the checks pass, see the other files in this folder.
 * Inputs: two versions in git. The change is everything from their branch point to the head.
 * Outputs: the offending files on stdout, one per line. Exit code 0 allowed, 1 rejected, 2 wrong usage.
 * Side effects: none. Safe to repeat. Reads the change through git and never runs it. Needs no installed packages.
 *
 * Usage:
 *   node checks/protected-files.ts --base main --head HEAD
 *
 * Related: docs/conventions.md, checks/support/protection.ts (the rule itself), .github/workflows/verdict.yml
 */
import { parseArgs } from 'node:util';

import { FAILED, PASSED, requireOption, runCheck } from './support/cli.ts';
import { filesChangedBetween, findBranchPoint, resolveCommit, treeOfCommit } from './support/git.ts';
import { findOffenders } from './support/protection.ts';
import { onOneLine } from './support/text.ts';
import type { Tree } from './support/tree.ts';

const THIS_CHECK = 'checks/protected-files.ts';

/** Commits of another change that were squashed into `main` look like edits of this change until `main` is merged. */
function isSameIn(main: Tree, change: Tree, path: string): boolean {
  if (!main.files.has(path) || !change.files.has(path)) return main.files.has(path) === change.files.has(path);
  return main.read(path) === change.read(path);
}

await runCheck(() => {
  const { values } = parseArgs({ options: { base: { type: 'string' }, head: { type: 'string' } } });
  const base = resolveCommit(requireOption(values.base, 'base'));
  const head = resolveCommit(requireOption(values.head, 'head'));

  const main = treeOfCommit(base);
  if (!main.files.has(THIS_CHECK)) {
    console.error('В основной версии этой проверки ещё нет: защита начнёт действовать после этого изменения.');
    return PASSED;
  }
  const branchPoint = findBranchPoint(base, head);
  const change = treeOfCommit(head);
  const offenders = findOffenders(filesChangedBetween(branchPoint, head), treeOfCommit(branchPoint), change);
  if (offenders.length === 0) return PASSED;

  console.error('Эти файлы не дают влить изменение. Их нельзя менять вместе с кодом, а закрытый тикет нельзя открыть заново');
  console.error('(docs/conventions.md):');
  for (const path of offenders) console.log(onOneLine(path));
  if (offenders.some((path) => isSameIn(main, change, path))) {
    console.error('Часть из них уже такая же в основной версии. Влейте её в свою ветку: git merge main.');
  }
  return FAILED;
});
