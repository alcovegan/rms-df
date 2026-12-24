/**
 * Script: build, "pnpm build".
 *
 * Created: 2026-12-24
 * Status: active
 *
 * Purpose: builds every program with a page, that is every folder in `apps/` with an `index.html`. The server is not
 *   built: Node runs its sources.
 * Why this exists: types and tests do not look at `index.html` and styles, so only a build shows that the page is whole.
 * When to use: before a commit; GitHub runs it for every change.
 * When not to use: to work on the page, `pnpm dev` needs no build.
 * Inputs: the files on the disk. Outputs: `dist/` in the folder of the program, exit code 0 or 1.
 * Side effects: replaces `dist/`, which git ignores. Safe to repeat.
 *
 * Usage:
 *   node checks/build.ts
 *
 * Related: apps/web/vite.config.ts, checks/README.md
 */
import { dirname, join } from 'node:path';

import { FAILED, PASSED, runCheck } from './support/cli.ts';
import { REPOSITORY_ROOT } from './support/git.ts';
import { runTool } from './support/tools.ts';
import { workingTree } from './support/working-tree.ts';

const PAGE = /^apps\/[^/]+\/index\.html$/;

await runCheck(async () => {
  const programs = [...workingTree().files].filter((path) => PAGE.test(path)).map((path) => dirname(path));
  if (programs.length === 0) throw new Error('в apps/ нет ни одной программы с index.html');
  let result = PASSED;
  for (const program of programs) {
    const built = await runTool(['vite', 'vite'], ['build'], { cwd: join(REPOSITORY_ROOT, program) });
    if (built !== PASSED) result = FAILED;
  }
  return result;
});
