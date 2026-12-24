import { posix } from 'node:path';

import { isTestFile } from './file-names.ts';
import { hasOnlyProgressEdits, isResolved } from './ticket-text.ts';
import type { ChangedFile, Tree } from './tree.ts';

/*
 * The case of the letters is ignored everywhere below: on a Mac `Checks/lint.ts` is the same file as `checks/lint.ts`.
 */
const PROTECTED_FOLDER = /^(scenarios|checks|\.github|\.scratch|docs\/adr)\//i;
const PROTECTED_FILE = /^(GLOSSARY|CLAUDE)\.md$/i;
/**
 * Configs of the tools that check the code, in any folder and with any ending the tools understand. pnpm runs its own file
 * while it installs the packages, that is before the checks, and so could change them. What .gitignore names is seen
 * neither by git nor by the linter.
 */
const TOOL_CONFIG =
  /^(tsconfig[^/]*\.json|vitest\.[^/]+|playwright[^/]*\.config\.[^/]+|\.pnpmfile\.[^/]+|\.gitignore|\.?(oxlint|eslint|dependency-cruiser|stryker)[^/]*)$/i;
const PACKAGE_TSCONFIG = /^(apps|packages)\/[^/]+\/tsconfig[^/]*\.json$/;
const PACKAGE_VITEST_CONFIG = /^(apps|packages)\/[^/]+\/vitest\.config\.[^/]+$/;
const TICKET = /^\.scratch\/[^/]+\/issues\/[^/]+\.md$/;

export function isTicket(path: string): boolean {
  return TICKET.test(path);
}

/** A new package brings its own configs. Vitest reads one config per package, so a second one would replace the first. */
function isConfigOfNewPackage({ path, status }: ChangedFile, before: Tree): boolean {
  if (status !== 'added') return false;
  if (PACKAGE_TSCONFIG.test(path)) return true;
  if (!PACKAGE_VITEST_CONFIG.test(path)) return false;
  const start = `${posix.dirname(path)}/vitest.`;
  return ![...before.files].some((file) => file.startsWith(start));
}

function isProtected(file: ChangedFile, before: Tree): boolean {
  if (PROTECTED_FOLDER.test(file.path) || PROTECTED_FILE.test(file.path)) return true;
  return TOOL_CONFIG.test(posix.basename(file.path)) && !isConfigOfNewPackage(file, before);
}

/** Everything that is not protected, not a document and not a test. Only code can be fitted to a check, or a check to it. */
export function hasCode(changes: readonly ChangedFile[], before: Tree): boolean {
  return changes.some((file) => !isProtected(file, before) && !file.path.endsWith('.md') && !isTestFile(file.path));
}

function isTicketProgress({ path, status }: ChangedFile, before: Tree, after: Tree): boolean {
  return isTicket(path) && status === 'edited' && hasOnlyProgressEdits(before.read(path), after.read(path));
}

/** The scenarios of a resolved ticket have to pass from then on. Opening or deleting it would switch them off. */
function isOpenedAgain({ path, status }: ChangedFile, before: Tree, after: Tree): boolean {
  if (!isTicket(path) || status === 'added' || !isResolved(before.read(path))) return false;
  return status === 'deleted' || !isResolved(after.read(path));
}

/** Files that the change may not touch: protected ones next to code, and resolved tickets that it opens again. */
export function findOffenders(changes: readonly ChangedFile[], before: Tree, after: Tree): string[] {
  const isWithCode = hasCode(changes, before);
  return changes
    .filter(
      (file) =>
        isOpenedAgain(file, before, after) ||
        (isWithCode && isProtected(file, before) && !isTicketProgress(file, before, after)),
    )
    .map(({ path }) => path);
}
