import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { REPOSITORY_ROOT } from './git.ts';
import type { Tree } from './tree.ts';

/** Made by the tools, see .gitignore. A folder with such a name anywhere else is ordinary code. */
const GENERATED_FOLDER = /^(dist-types|reports|test-results|playwright-report|\.stryker-tmp|(apps|packages)\/[^/]+\/dist(-types)?)$/;

/** History, installed packages and the settings of an agent on this machine. */
const SETTINGS_OR_PACKAGES = /(^|\/)node_modules$|^\.(git|claude)$/;

function isLeftOut(folder: string): boolean {
  const isOtherRepository = existsSync(join(REPOSITORY_ROOT, folder, '.git'));
  return SETTINGS_OR_PACKAGES.test(folder) || GENERATED_FOLDER.test(folder) || isOtherRepository;
}

function filesIn(folder: string): string[] {
  return readdirSync(join(REPOSITORY_ROOT, folder), { withFileTypes: true }).flatMap((entry) => {
    const path = folder === '' ? entry.name : `${folder}/${entry.name}`;
    if (!entry.isDirectory()) return [path];
    return isLeftOut(path) ? [] : filesIn(path);
  });
}

/**
 * The repository as it is on the disk, also what is not committed yet. Reads the disk and not git, so it also works in a
 * copy without the history, and `.gitignore` hides nothing.
 */
export function workingTree(): Tree {
  return {
    files: new Set(filesIn('')),
    read: (path) => readFileSync(join(REPOSITORY_ROOT, path), 'utf8'),
  };
}
