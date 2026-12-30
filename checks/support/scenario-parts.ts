import type { ScenarioFolder } from './scenario-folders.ts';

/**
 * Each of them takes several minutes, because every scenario in it runs whole checks. Playwright divides scenarios by their
 * number and not by their time, so without this both would end up in one part, and everybody would wait for that one.
 */
const LONG_FILES = [
  'scenarios/stage-1/02-checks-and-protected-scenarios/earlier-tests.spec.ts',
  'scenarios/stage-1/02-checks-and-protected-scenarios/check-commands.spec.ts',
];
const PART = /^(\d+)\/(\d+)$/;

/** What one part runs: a long file alone, or its share of everything without the long files. */
export type ScenarioPart = { readonly only: string } | { readonly shard: string; readonly without: readonly string[] };

/**
 * All parts together run every scenario exactly once, whatever their number is: the first ones take a long file each, the
 * others divide the rest. If there are too few parts for that, all of them divide everything.
 *
 * @param part For example "3/10".
 */
export function planPart(part: string, folders: readonly Pick<ScenarioFolder, 'path'>[], longFiles: readonly string[] = LONG_FILES): ScenarioPart {
  const [, position, total] = PART.exec(part) ?? [];
  const long = longFiles.filter((file) => folders.some(({ path }) => file.startsWith(`${path}/`)));
  // What cannot be read is left to Playwright, it says what is wrong.
  if (position === undefined || Number(total) <= long.length) return { shard: part, without: [] };
  const only = long[Number(position) - 1];
  if (only !== undefined) return { only };
  return { shard: `${Number(position) - long.length}/${Number(total) - long.length}`, without: long };
}
