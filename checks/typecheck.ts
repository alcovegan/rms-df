/**
 * Script: types, "pnpm typecheck".
 *
 * Created: 2026-12-24
 * Status: active
 *
 * Purpose: runs the TypeScript compiler over every project, and makes sure that no source file, wherever it is, and no strict
 *   option is left out.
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
import { REPOSITORY_ROOT } from './support/git.ts';
import { isJavaScript } from './support/file-names.ts';
import { sourceFiles } from './support/source-files.ts';
import { runTool } from './support/tools.ts';
import { workingTree } from './support/working-tree.ts';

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

function askCompiler(project: string, question: '--showConfig' | '--listFilesOnly'): string {
  const compiler = join(REPOSITORY_ROOT, 'node_modules/typescript/bin/tsc');
  const { status, stdout } = spawnSync(process.execPath, [compiler, '-p', project, question], {
    cwd: REPOSITORY_ROOT,
    encoding: 'utf8',
  });
  if (status !== 0) {
    // The list of files comes first or last, depending on the question.
    const reasons = stdout.split('\n').filter((line) => line.includes('error TS'));
    throw new Error(`${project}: ${reasons.join('\n')}`);
  }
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
  ];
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
    // The compiler can read it, but by default does not check it.
    if (isJavaScript(path)) problems.push(`${path}: типы в JavaScript не проверяются, нужен TypeScript`);
    else if (!checked.has(path) && !VITEST_CONFIG.test(path)) problems.push(`${path}: типы этого файла никто не проверяет`);
  }
  for (const problem of problems) console.error(problem);

  const compiled = await runTool(['typescript', 'tsc'], ['-b', 'tsconfig.json', ...projects]);
  return compiled === PASSED && problems.length === 0 ? PASSED : FAILED;
});
