/** What a file is for, judged by its name. The names are explained in docs/conventions.md. */

export const CODE_FOLDERS = ['apps', 'packages', 'scripts', 'checks', 'scenarios'] as const;

const SOURCE_FILE = /\.[cm]?[jt]sx?$/;
const JAVASCRIPT_FILE = /\.[cm]?jsx?$/;
const FILE_WITH_TESTS = /\.(test|spec)\.[cm]?[jt]sx?$/;
const FILE_OF_TESTS = /\.(test|spec|cases)\.[^/]+$|(^|\/)(test-support|__snapshots__)\//;
const SCENARIOS = /^scenarios\//;

export function isSourceFile(path: string): boolean {
  return SOURCE_FILE.test(path);
}

export function isJavaScript(path: string): boolean {
  return JAVASCRIPT_FILE.test(path);
}

/** Tests that Vitest runs. Files in `scenarios/` have similar names, but they are for Playwright. */
export function isUnitTest(path: string): boolean {
  return FILE_WITH_TESTS.test(path) && !SCENARIOS.test(path);
}

/** Unit tests together with their data and helpers. */
export function isTestFile(path: string): boolean {
  return FILE_OF_TESTS.test(path) && !SCENARIOS.test(path);
}
