import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { REPOSITORY_ROOT, type Tree } from './git.ts';
import { CODE_FOLDERS } from './source-files.ts';

const FOLDERS = [...CODE_FOLDERS, '.scratch'];
/** They are made by tools and are not in the repository. A file added there on purpose is found by checks/lint.ts. */
const GENERATED_FOLDERS = new Set(['node_modules', 'dist', 'dist-types']);

function filesIn(folder: string): string[] {
  return readdirSync(join(REPOSITORY_ROOT, folder), { withFileTypes: true }).flatMap((entry) => {
    const path = `${folder}/${entry.name}`;
    if (!entry.isDirectory()) return [path];
    return GENERATED_FOLDERS.has(entry.name) ? [] : filesIn(path);
  });
}

/**
 * The code, the tickets and the files in the root as they are on the disk, also those that are not committed yet. Reads
 * the disk and not git, so it also works in a copy without the history, and `.gitignore` hides nothing.
 */
export function workingTree(): Tree {
  const inRoot = readdirSync(REPOSITORY_ROOT, { withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map(({ name }) => name);
  const inFolders = FOLDERS.filter((folder) => existsSync(join(REPOSITORY_ROOT, folder))).flatMap(filesIn);
  return {
    files: new Set([...inRoot, ...inFolders]),
    read: (path) => readFileSync(join(REPOSITORY_ROOT, path), 'utf8'),
  };
}
