import { posix } from 'node:path';

import { hasOnlyProgressEdits, isResolved } from './ticket-text.ts';

export interface ChangedFile {
  readonly path: string;
  /** A renamed file is a deleted one and an added one. */
  readonly status: 'added' | 'edited' | 'deleted';
  /** Both versions of an edited ticket. */
  readonly ticket?: { readonly before: string; readonly after: string };
}

const PROTECTED_FOLDER = /^(scenarios|checks|\.github|\.scratch|docs\/adr)\//;
const PROTECTED_FILES = new Set(['GLOSSARY.md', 'CLAUDE.md']);
/** Configs of the tools that check the code, in any folder and with any ending the tools understand. */
const TOOL_CONFIG = /^(tsconfig[^/]*\.json|vitest\.[^/]+|playwright[^/]*\.config\.[^/]+|\.?(oxlint|eslint|dependency-cruiser|stryker)[^/]*)$/;
const PACKAGE_TSCONFIG = /^(apps|packages)\/[^/]+\/tsconfig[^/]*\.json$/;
const PACKAGE_VITEST_CONFIG = /^(apps|packages)\/[^/]+\/vitest\.config\.[^/]+$/;
const TICKET = /^\.scratch\/[^/]+\/issues\/[^/]+\.md$/;

export function isTicket(path: string): boolean {
  return TICKET.test(path);
}

/** A new package brings its own configs. Vitest reads one config per package, so a second one would replace the first. */
function isConfigOfNewPackage({ path, status }: ChangedFile, filesBefore: ReadonlySet<string>): boolean {
  if (status !== 'added') return false;
  if (PACKAGE_TSCONFIG.test(path)) return true;
  if (!PACKAGE_VITEST_CONFIG.test(path)) return false;
  const start = `${posix.dirname(path)}/vitest.`;
  return ![...filesBefore].some((file) => file.startsWith(start));
}

function isProtected(file: ChangedFile, filesBefore: ReadonlySet<string>): boolean {
  if (PROTECTED_FOLDER.test(file.path) || PROTECTED_FILES.has(file.path)) return true;
  return TOOL_CONFIG.test(posix.basename(file.path)) && !isConfigOfNewPackage(file, filesBefore);
}

function isTicketProgress({ ticket }: ChangedFile): boolean {
  if (!ticket || !hasOnlyProgressEdits(ticket.before, ticket.after)) return false;
  return !isResolved(ticket.before) || isResolved(ticket.after);
}

/** Protected files that the change may not touch, because it also touches code. */
export function findOffenders(changes: readonly ChangedFile[], filesBefore: ReadonlySet<string>): string[] {
  const protectedFiles = changes.filter((file) => isProtected(file, filesBefore));
  const hasCode = changes.some((file) => !protectedFiles.includes(file) && !file.path.endsWith('.md'));
  if (!hasCode) return [];
  return protectedFiles.filter((file) => !isTicketProgress(file)).map(({ path }) => path);
}
