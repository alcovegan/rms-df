/**
 * Script: types, "pnpm typecheck".
 *
 * Created: 2026-12-24
 * Status: active
 *
 * Purpose: runs the TypeScript compiler over every project, and makes sure that no file and no strict option is left out.
 * Why not just `tsc -b`: a new package comes with its own tsconfig.json, which could check nothing or check it loosely.
 * When to use: before a commit; GitHub runs it for every change.
 * When not to use: for the interface alone `tsc -b apps/web` is faster.
 * Inputs: the files on the disk. Outputs: messages, exit code 0 or 1.
 * Side effects: writes `dist-types/`, which git ignores. Safe to repeat.
 *
 * Usage:
 *   node checks/typecheck.ts
 *
 * Related: tsconfig.base.json, checks/README.md
 */
import { spawnSync } from 'node:child_process';
import { join, relative } from 'node:path';

import { FAILED, PASSED, runCheck } from './support/cli.ts';
import { REPOSITORY_ROOT, workingTree } from './support/git.ts';
import { sourceFiles } from './support/source-files.ts';
import { runTool } from './support/tools.ts';

const CONFIG = /(^|\/)tsconfig[^/]*\.json$/;
/** The list of projects, the common part of all of them, and the aliases for dependency-cruiser. */
const NOT_PROJECTS = new Set(['tsconfig.json', 'tsconfig.base.json', 'tsconfig.depcruise.json']);
/** Vitest itself reads them, and in `packages/domain` they would bring in the types of Node. */
const VITEST_CONFIG = /(^|\/)vitest\.config\.ts$/;

const REQUIRED_OPTIONS = [
  'strict',
  'noUncheckedIndexedAccess',
  'exactOptionalPropertyTypes',
  'noImplicitOverride',
  'noImplicitReturns',
  'noUnusedLocals',
  'noUnusedParameters',
];
const PARTS_OF_STRICT = [
  'alwaysStrict',
  'noImplicitAny',
  'noImplicitThis',
  'strictBindCallApply',
  'strictBuiltinIteratorReturn',
  'strictFunctionTypes',
  'strictNullChecks',
  'strictPropertyInitialization',
  'useUnknownInCatchVariables',
];
/** Components of shadcn/ui are written without this option. */
const ALLOWED_RELAXATIONS = new Set(['apps/web/tsconfig.json: exactOptionalPropertyTypes']);

function askCompiler(project: string, question: '--showConfig' | '--listFilesOnly'): string {
  const compiler = join(REPOSITORY_ROOT, 'node_modules/typescript/bin/tsc');
  const { status, stdout } = spawnSync(process.execPath, [compiler, '-p', project, question], {
    cwd: REPOSITORY_ROOT,
    encoding: 'utf8',
  });
  if (status !== 0) throw new Error(`${project}: ${stdout.trim()}`);
  return stdout;
}

function findRelaxations(project: string): string[] {
  const { compilerOptions } = JSON.parse(askCompiler(project, '--showConfig')) as {
    compilerOptions: Readonly<Record<string, unknown>>;
  };
  return [
    ...REQUIRED_OPTIONS.filter((option) => compilerOptions[option] !== true),
    ...PARTS_OF_STRICT.filter((option) => compilerOptions[option] === false),
    ...(compilerOptions['noCheck'] === true ? ['noCheck'] : []),
  ].filter((option) => !ALLOWED_RELAXATIONS.has(`${project}: ${option}`));
}

function filesOf(project: string): string[] {
  return askCompiler(project, '--listFilesOnly')
    .split('\n')
    .map((file) => relative(REPOSITORY_ROOT, file.trim()));
}

await runCheck(async () => {
  const tree = workingTree();
  const projects = [...tree.files].filter((path) => CONFIG.test(path) && !NOT_PROJECTS.has(path));

  const problems = projects.flatMap((project) =>
    findRelaxations(project).map((option) => `${project}: настройка ${option} слабее, чем в tsconfig.base.json`),
  );
  const checked = new Set(projects.flatMap(filesOf));
  for (const path of sourceFiles(tree)) {
    if (!checked.has(path) && !VITEST_CONFIG.test(path)) problems.push(`${path}: типы этого файла никто не проверяет`);
  }
  for (const problem of problems) console.error(problem);

  const compiled = await runTool(['typescript', 'tsc'], ['-b', 'tsconfig.json', ...projects]);
  return compiled === PASSED && problems.length === 0 ? PASSED : FAILED;
});
