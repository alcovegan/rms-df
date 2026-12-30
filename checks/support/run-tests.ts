import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { FAILED, PASSED } from './cli.ts';
import { REPOSITORY_ROOT } from './git.ts';
import type { ScenarioFolder } from './scenario-folders.ts';
import { planPart } from './scenario-parts.ts';
import { findEvasions, readPlaywrightReport, type TestOutcome } from './test-report.ts';
import { runTool } from './tools.ts';
import { REPORT_VARIABLE } from './vitest-reporter.ts';

const SPECIAL_CHARACTERS = /[\\^$.*+?()[\]{}|]/g;
const SCENARIO_ROOT = /^scenarios\//;
const VITEST_REPORTER = fileURLToPath(new URL('vitest-reporter.ts', import.meta.url));

export interface TestRun {
  readonly exitCode: number;
  readonly outcomes: readonly TestOutcome[];
}

/** Gives the tool a place for its report and reads it afterwards. A tool that has crashed leaves none. */
async function withReport(run: (reportFile: string) => Promise<number>): Promise<{ exitCode: number; report: unknown }> {
  const folder = mkdtempSync(join(tmpdir(), 'rms-test-report-'));
  try {
    const reportFile = join(folder, 'report.json');
    const exitCode = await run(reportFile);
    const report: unknown = existsSync(reportFile) ? JSON.parse(readFileSync(reportFile, 'utf8')) : undefined;
    return { exitCode, report };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** Playwright takes regular expressions. */
function escape(text: string): string {
  return text.replaceAll(SPECIAL_CHARACTERS, String.raw`\$&`);
}

/** @param names Parts of file names, to run only some of the tests. */
export async function runUnitTests(names: readonly string[] = [], cwd = REPOSITORY_ROOT): Promise<TestRun> {
  const { exitCode, report } = await withReport((reportFile) =>
    runTool(
      ['vitest', 'vitest'],
      ['run', '--allowOnly=false', '--reporter=default', `--reporter=${VITEST_REPORTER}`, ...names],
      { cwd, env: { ...process.env, [REPORT_VARIABLE]: reportFile } },
    ),
  );
  if (report === undefined) return { exitCode: exitCode === PASSED ? FAILED : exitCode, outcomes: [] };
  return { exitCode, outcomes: report as TestOutcome[] };
}

/** @param paths Folders, with a slash at the end, or files. */
async function runPlaywright(
  paths: readonly string[],
  reporters: string,
  extraArguments: readonly string[],
  cwd: string,
): Promise<TestRun> {
  const filters = paths.map((path) => `/${escape(path)}`);
  const { exitCode, report } = await withReport((reportFile) =>
    runTool(
      ['@playwright/test', 'playwright'],
      ['test', '--config=playwright.config.ts', '--forbid-only', `--reporter=${reporters}`, ...extraArguments, ...filters],
      { cwd, env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_FILE: reportFile } },
    ),
  );
  if (report === undefined) return { exitCode: exitCode === PASSED ? FAILED : exitCode, outcomes: [] };
  return { exitCode, outcomes: readPlaywrightReport(report, cwd) };
}

const foldersOf = (folders: readonly ScenarioFolder[]) => folders.map(({ path }) => `${path}/`);

export interface ScenarioRunOptions {
  /** For example "1/2": only this part of the scenarios, see `scenario-parts.ts`. */
  readonly shard?: string | undefined;
  readonly cwd?: string;
}

/** Runs all scenarios in the folders. */
export function runScenarios(
  folders: readonly ScenarioFolder[],
  { shard, cwd = REPOSITORY_ROOT }: ScenarioRunOptions = {},
): Promise<TestRun> {
  if (folders.length === 0) return Promise.resolve({ exitCode: PASSED, outcomes: [] });
  if (shard === undefined) return runPlaywright(foldersOf(folders), 'list,json', [], cwd);
  const part = planPart(shard, folders);
  if ('only' in part) return runPlaywright([part.only], 'list,json', [], cwd);
  // Playwright compares this with the path from the folder of the scenarios on, followed by the title.
  const without = part.without.map((file) => escape(file.replace(SCENARIO_ROOT, '')));
  return runPlaywright(foldersOf(folders), 'list,json', [`--shard=${part.shard}`, ...(without.length > 0 ? [`--grep-invert=${without.join('|')}`] : [])], cwd);
}

/** Folders whose files have no scenario at all. Every part of a run would only see that some files are missing in it. */
export async function findEmptyFolders(folders: readonly ScenarioFolder[]): Promise<ScenarioFolder[]> {
  if (folders.length === 0) return [];
  const { outcomes } = await runPlaywright(foldersOf(folders), 'json', ['--list'], REPOSITORY_ROOT);
  return folders.filter(({ path }) => !outcomes.some(({ file }) => file.startsWith(`${path}/`)));
}

/** Prints tests that have checked nothing and returns the exit code of the run with them in mind. */
export function judgeRun({ exitCode, outcomes }: TestRun): number {
  // After a failure Playwright skips the rest of the file by itself, and that is nobody's trick.
  if (exitCode !== PASSED) return exitCode;
  const evasions = findEvasions(outcomes);
  for (const evasion of evasions) console.error(evasion);
  return evasions.length === 0 ? PASSED : FAILED;
}
