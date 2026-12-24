import { isTicket } from './protection.ts';
import { isResolved } from './ticket-text.ts';
import type { Tree } from './tree.ts';

/** `scenarios/<feature>/<NN>-<name>/` belongs to `.scratch/<feature>/issues/<NN>-*.md`. */
export interface ScenarioFolder {
  readonly path: string;
  readonly feature: string;
  readonly ticket: string;
}

export interface SortedScenarios {
  /** They have to pass. */
  readonly inForce: readonly ScenarioFolder[];
  /** Written before the code, so they may still fail. */
  readonly waiting: readonly ScenarioFolder[];
  /** Folders and files that no ticket would ever put in force. */
  readonly ownerless: readonly string[];
}

const SCENARIO_FILE = /^scenarios\/.*\.(spec|test)\.[cm]?[jt]sx?$/;
const FOLDER = /^(scenarios\/([^/]+)\/(\d+)-[^/]+)\//;

/**
 * @param versions Where to look for tickets. A ticket resolved in `main` stays resolved, even if the change opens it.
 */
export function sortScenarios(scenarios: Tree, versions: readonly Tree[]): SortedScenarios {
  const folders = new Map<string, ScenarioFolder>();
  const ownerless = new Set<string>();
  for (const file of scenarios.files) {
    if (!SCENARIO_FILE.test(file)) continue;
    const [, path, feature, ticket] = FOLDER.exec(file) ?? [];
    if (path && feature && ticket) folders.set(path, { path, feature, ticket });
    else ownerless.add(file);
  }

  const inForce: ScenarioFolder[] = [];
  const waiting: ScenarioFolder[] = [];
  for (const folder of folders.values()) {
    const start = `.scratch/${folder.feature}/issues/${folder.ticket}-`;
    const tickets = versions.flatMap((version) =>
      [...version.files].filter((path) => isTicket(path) && path.startsWith(start)).map((path) => version.read(path)),
    );
    if (tickets.length === 0) ownerless.add(folder.path);
    else (tickets.some(isResolved) ? inForce : waiting).push(folder);
  }
  return { inForce, waiting, ownerless: [...ownerless] };
}
