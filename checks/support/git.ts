import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { UsageError } from './cli.ts';
import { type ChangedFile, isTicket } from './protection.ts';

export const REPOSITORY_ROOT = fileURLToPath(new URL('../..', import.meta.url));

const MAX_OUTPUT_BYTES = 256 * 1024 * 1024;
const STATUS_NAMES: Readonly<Record<string, ChangedFile['status']>> = { A: 'added', D: 'deleted' };

export function git(...args: string[]): string {
  const { status, stdout, stderr, error } = spawnSync('git', ['-C', REPOSITORY_ROOT, ...args], {
    encoding: 'utf8',
    maxBuffer: MAX_OUTPUT_BYTES,
  });
  if (error) throw error;
  if (status !== 0) throw new Error(`git ${args[0]}: ${stderr.trim()}`);
  return stdout;
}

function splitNames(output: string): string[] {
  return output.split('\0').filter((name) => name !== '');
}

/** The commit behind a branch, a tag or a hash. */
export function resolveCommit(ref: string): string {
  try {
    return git('rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`).trim();
  } catch {
    // git says nothing useful here, and the only possible reason is the name itself.
    throw new UsageError(`в git нет версии «${ref}»`);
  }
}

/** Where the change has branched off: what happened in `main` later is not a part of the change. */
export function findBranchPoint(base: string, head: string): string {
  try {
    return git('merge-base', base, head).trim();
  } catch {
    throw new UsageError('у этих версий нет общей истории');
  }
}

/** Files of the repository at one moment. */
export interface Tree {
  readonly files: ReadonlySet<string>;
  read(path: string): string;
}

export function treeOfCommit(commit: string): Tree {
  return {
    files: new Set(splitNames(git('ls-tree', '-r', '-z', '--name-only', '--full-tree', commit))),
    read: (path) => git('show', `${commit}:${path}`),
  };
}

/** The files on the disk, also those that are not committed yet. */
export function workingTree(): Tree {
  const listed = splitNames(git('ls-files', '-z', '--cached', '--others', '--exclude-standard'));
  return {
    files: new Set(listed.filter((path) => existsSync(join(REPOSITORY_ROOT, path)))),
    read: (path) => readFileSync(join(REPOSITORY_ROOT, path), 'utf8'),
  };
}

export function filesChangedBetween(before: string, after: string): ChangedFile[] {
  // Without --no-renames a protected file could leave its folder unnoticed.
  const fields = splitNames(git('diff', '--name-status', '--no-renames', '-z', before, after));
  const changes: ChangedFile[] = [];
  for (let index = 0; index + 1 < fields.length; index += 2) {
    const path = fields[index + 1] ?? '';
    const status = STATUS_NAMES[fields[index] ?? ''] ?? 'edited';
    const isEditedTicket = status === 'edited' && isTicket(path);
    changes.push({
      path,
      status,
      ...(isEditedTicket
        ? { ticket: { before: git('show', `${before}:${path}`), after: git('show', `${after}:${path}`) } }
        : {}),
    });
  }
  return changes;
}
