/**
 * Script: code rules, "pnpm lint".
 *
 * Created: 2026-12-24
 * Status: active
 *
 * Purpose: runs oxlint with the config of the repository, and makes sure that nobody has switched a rule off for himself.
 * Why not just `oxlint`: it obeys comments in the code, configs in subfolders and `.gitignore`, all open to an author of
 *   the code.
 * When to use: before a commit; GitHub runs it for every change.
 * Inputs: the files on the disk. Outputs: messages, exit code 0 or 1.
 * Side effects: none. Safe to repeat.
 *
 * Usage:
 *   node checks/lint.ts
 *
 * Related: .oxlintrc.json, checks/README.md
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { FAILED, PASSED, runCheck } from './support/cli.ts';
import { git, REPOSITORY_ROOT } from './support/git.ts';
import { findDisabledRules, sourceFiles } from './support/source-files.ts';
import { runTool } from './support/tools.ts';
import { workingTree } from './support/working-tree.ts';

/** Files that git keeps although `.gitignore` names them: the tools believe `.gitignore` and skip them. */
function trackedButIgnored(): string[] {
  // A copy of the sources without the history has nothing tracked.
  if (!existsSync(join(REPOSITORY_ROOT, '.git'))) return [];
  return git('ls-files', '-z', '--cached', '--ignored', '--exclude-standard')
    .split('\0')
    .filter((path) => path !== '');
}

await runCheck(async () => {
  const tree = workingTree();
  const problems = [
    ...sourceFiles(tree).flatMap((path) =>
      findDisabledRules(tree.read(path)).map((line) => `${path}:${line}: проверку нельзя отключать в коде`),
    ),
    ...trackedButIgnored().map((path) => `${path}: файл назван в .gitignore, поэтому проверки его не видят`),
  ];
  for (const problem of problems) console.error(problem);

  const linted = await runTool(
    ['oxlint', 'oxlint'],
    ['--config', '.oxlintrc.json', '--disable-nested-config', '--deny-warnings'],
  );
  return linted === PASSED && problems.length === 0 ? PASSED : FAILED;
});
