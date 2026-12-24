import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { FAILED, PASSED } from './cli.ts';
import { REPOSITORY_ROOT } from './git.ts';
import type { ScenarioFolder } from './scenario-folders.ts';
import { findEvasions, readPlaywrightReport, type TestOutcome } from './test-report.ts';
import { runTool } from './tools.ts';
import { REPORT_VARIABLE } from './vitest-reporter.ts';

const SPECIAL_CHARACTERS = /[\\^$.*+?()[\]{}|]/g;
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

async function runPlaywright(
  folders: readonly ScenarioFolder[],
  reporters: string,
  extraArguments: readonly string[],
  cwd: string,
): Promise<TestRun> {
  // Playwright takes regular expressions, so names are escaped.
  const filters = folders.map(({ path }) => `/${path.replaceAll(SPECIAL_CHARACTERS, String.raw`\$&`)}/`);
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

export interface ScenarioRunOptions {
  /** For example "1/2": only this part of the files. */
  readonly shard?: string | undefined;
  readonly cwd?: string;
}

/** Runs all scenarios in the folders. */
export function runScenarios(
  folders: readonly ScenarioFolder[],
  { shard, cwd = REPOSITORY_ROOT }: ScenarioRunOptions = {},
): Promise<TestRun> {
  if (folders.length === 0) return Promise.resolve({ exitCode: PASSED, outcomes: [] });
  return runPlaywright(folders, 'list,json', shard === undefined ? [] : [`--shard=${shard}`], cwd);
}

/** Folders whose files have no scenario at all. Every part of a run would only see that some files are missing in it. */
export async function findEmptyFolders(folders: readonly ScenarioFolder[]): Promise<ScenarioFolder[]> {
  if (folders.length === 0) return [];
  const { outcomes } = await runPlaywright(folders, 'json', ['--list'], REPOSITORY_ROOT);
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
