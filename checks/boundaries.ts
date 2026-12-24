/**
 * Script: boundaries between the parts of the repository, "pnpm boundaries".
 *
 * Created: 2026-12-24
 * Status: active
 *
 * Purpose: checks the table of dependencies in docs/architecture.md.
 * Why not just `depcruise`: it sees only imports with a plain file name. A training program could still get code of RMS
 *   through its package.json, through a name put together while it runs, or through a symbolic link.
 *   It also keeps the helpers of tests apart: checks/earlier-tests.ts takes them from `main` and finds them by their names.
 * When to use: before a commit; GitHub runs it for every change.
 * When not to use: it does not say whether the parts work together, scenarios do.
 * Inputs: the files on the disk. Outputs: messages, exit code 0 or 1.
 * Side effects: none. Safe to repeat.
 *
 * Usage:
 *   node checks/boundaries.ts
 *
 * Related: .dependency-cruiser.cjs, docs/architecture.md, docs/adr/0006
 */
import { lstatSync } from 'node:fs';
import { join } from 'node:path';

import { FAILED, PASSED, runCheck } from './support/cli.ts';
import { CODE_FOLDERS, isTestFile } from './support/file-names.ts';
import { REPOSITORY_ROOT } from './support/git.ts';
import { findHiddenImports, findUsesOfRms, sourceFiles } from './support/source-files.ts';
import { findMisplacedTestCode, findPackageEntries } from './support/test-code.ts';
import { readOutputOfTool, runTool } from './support/tools.ts';
import { workingTree } from './support/working-tree.ts';
import type { Tree } from './support/tree.ts';

const CRUISER = ['dependency-cruiser', 'depcruise'] as const;
const CRUISE = ['--config', '.dependency-cruiser.cjs', ...CODE_FOLDERS];
/** The training till and, later, the training site. */
const TRAINING_PROGRAM = /^apps\/training-[^/]+\//;
const TRAINING_MANIFEST = /^apps\/training-[^/]+\/package\.json$/;
const PACKAGE_MANIFEST = /^packages\/[^/]+\/package\.json$/;
const LOCAL_VERSION = /^(workspace|file|link|portal):|@rms\//;

function findDependenciesOnRms(manifestText: string): string[] {
  const manifest = JSON.parse(manifestText) as Readonly<Record<string, unknown>>;
  return Object.entries(manifest)
    .filter(([section]) => /dependencies$/i.test(section))
    .flatMap(([, packages]) => Object.entries(packages ?? {}))
    .filter(([name, version]) => name.startsWith('@rms/') || LOCAL_VERSION.test(String(version)))
    .map(([name]) => name);
}

function findProblemsOutsideOfImports(tree: Tree): string[] {
  const manifests = [...tree.files].filter((path) => TRAINING_MANIFEST.test(path));
  // Scenarios know nothing of the code, but they do name its files to spoil them on purpose.
  const sources = sourceFiles(tree).filter((path) => !path.startsWith('scenarios/') && !path.startsWith('checks/'));
  // A test may write a small program for another process, and there the names are put together.
  const withPlainImports = sources.filter((path) => !isTestFile(path) || TRAINING_PROGRAM.test(path));
  return [
    ...manifests.flatMap((path) =>
      findDependenciesOnRms(tree.read(path)).map((name) => `${path}: учебной программе нельзя зависеть от ${name}`),
    ),
    ...withPlainImports.flatMap((path) =>
      findHiddenImports(tree.read(path)).map((line) => `${path}:${line}: не видно, что загружается, нужно имя файла в кавычках`),
    ),
    ...sources
      .filter((path) => TRAINING_PROGRAM.test(path))
      .flatMap((path) => findUsesOfRms(tree.read(path)).map((line) => `${path}:${line}: учебной программе нельзя обращаться к коду RMS`)),
  ];
}

function findSymbolicLinks({ files }: Tree): string[] {
  return [...files]
    .filter((path) => lstatSync(join(REPOSITORY_ROOT, path)).isSymbolicLink())
    .map((path) => `${path}: символическая ссылка скрывает, чей это код`);
}

await runCheck(async () => {
  const tree = workingTree();
  const packageEntries = [...tree.files]
    .filter((path) => PACKAGE_MANIFEST.test(path))
    .flatMap((path) => findPackageEntries(path, tree.read(path)));
  const problems = [
    ...findProblemsOutsideOfImports(tree),
    ...findSymbolicLinks(tree),
    ...findMisplacedTestCode(JSON.parse(readOutputOfTool(CRUISER, [...CRUISE, '--output-type', 'json'])), packageEntries),
  ];
  for (const problem of problems) console.error(problem);

  const cruised = await runTool(CRUISER, CRUISE);
  return cruised === PASSED && problems.length === 0 ? PASSED : FAILED;
});
