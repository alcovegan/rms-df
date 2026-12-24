import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';

import { git, REPOSITORY_ROOT } from './git.ts';

const PACKAGE_FOLDERS = ['apps', 'packages'];

export interface TemporaryCopy {
  readonly directory: string;
  /** Takes the files from another version, as if this copy had never changed them. */
  restore(paths: readonly string[], commit: string): void;
  delete(paths: readonly string[]): void;
  remove(): void;
}

function inside(parent: string, path: string): boolean {
  return path.startsWith(`${parent}/`);
}

/** Links the same packages again. Packages of the repository itself have to lead to the copy, not back to the original. */
function linkPackages(from: string, to: string, root: string, copy: string): void {
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from).filter((name) => !name.startsWith('.'))) {
    const source = join(from, entry);
    if (entry.startsWith('@')) {
      linkPackages(source, join(to, entry), root, copy);
      continue;
    }
    const target = realpathSync(source);
    const isOwnPackage = inside(root, target) && !target.includes('/node_modules/');
    symlinkSync(isOwnPackage ? join(copy, relative(root, target)) : target, join(to, entry));
  }
}

function linkAllPackages(copy: string): void {
  const root = realpathSync(REPOSITORY_ROOT);
  const packages = PACKAGE_FOLDERS.flatMap((folder) =>
    existsSync(join(copy, folder)) ? readdirSync(join(copy, folder)).map((name) => join(folder, name)) : [],
  );
  for (const folder of ['.', ...packages]) {
    const installed = join(root, folder, 'node_modules');
    if (existsSync(installed)) linkPackages(installed, join(copy, folder, 'node_modules'), root, copy);
  }
}

/** Checks the version out next to the repository, with the installed packages. The repository itself stays as it is. */
export function createTemporaryCopy(commit: string): TemporaryCopy {
  const parent = realpathSync(mkdtempSync(join(tmpdir(), 'rms-earlier-tests-')));
  const directory = join(parent, 'copy');
  const remove = (): void => {
    if (existsSync(directory)) git('worktree', 'remove', '--force', directory);
    rmSync(parent, { recursive: true, force: true });
  };
  try {
    git('worktree', 'add', '--quiet', '--detach', directory, commit);
    linkAllPackages(directory);
  } catch (error) {
    remove();
    throw error;
  }
  return {
    directory,
    remove,
    delete(paths) {
      for (const path of paths) rmSync(join(directory, path), { force: true });
    },
    restore(paths, version) {
      if (paths.length === 0) return;
      for (const path of paths) mkdirSync(dirname(join(directory, path)), { recursive: true });
      const { status, stderr } = spawnSync(
        'git',
        ['-C', directory, '--literal-pathspecs', 'checkout', version, '--pathspec-from-file=-', '--pathspec-file-nul'],
        { input: paths.join('\0'), encoding: 'utf8' },
      );
      if (status !== 0) throw new Error(`git checkout: ${stderr.trim()}`);
    },
  };
}
