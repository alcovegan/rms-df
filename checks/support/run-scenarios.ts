import { PASSED } from './cli.ts';
import type { ScenarioFolder } from './scenario-folders.ts';
import { runTool, type ToolOptions } from './tools.ts';

const SPECIAL_CHARACTERS = /[\\^$.*+?()[\]{}|]/g;

/** Runs all scenarios in the folders. Playwright takes regular expressions, so names are escaped. */
export function runScenarios(
  folders: readonly ScenarioFolder[],
  extraArguments: readonly string[] = [],
  options: ToolOptions = {},
): Promise<number> {
  if (folders.length === 0) return Promise.resolve(PASSED);
  const filters = folders.map(({ path }) => `/${path.replaceAll(SPECIAL_CHARACTERS, String.raw`\$&`)}/`);
  return runTool(
    ['@playwright/test', 'playwright'],
    ['test', '--config=playwright.config.ts', '--forbid-only', ...extraArguments, ...filters],
    options,
  );
}
