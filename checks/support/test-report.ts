import { join, relative } from 'node:path';

/** What has happened to one test, whoever has run it. */
export interface TestOutcome {
  /** Path in the repository. */
  readonly file: string;
  readonly name: string;
  readonly result: 'passed' | 'failed' | 'skipped';
  /** The test is green only because the code does not work. */
  readonly isExpectedToFail: boolean;
}

/** Tests that look green without having checked anything. */
export function findEvasions(outcomes: readonly TestOutcome[]): string[] {
  return outcomes.flatMap(({ file, name, result, isExpectedToFail }) => {
    if (result === 'skipped') return [`${file}: тест пропущен: ${name}`];
    return isExpectedToFail ? [`${file}: тест обязан упасть, а должен проходить: ${name}`] : [];
  });
}

/** The part of Playwright's JSON report that is needed here. */
interface PlaywrightSuite {
  readonly title: string;
  readonly file: string;
  readonly specs: readonly {
    readonly title: string;
    readonly tests: readonly { readonly expectedStatus: string; readonly status: string }[];
  }[];
  readonly suites?: readonly PlaywrightSuite[];
}

interface PlaywrightReport {
  readonly config: { readonly rootDir: string };
  readonly suites: readonly PlaywrightSuite[];
}

function resultOf(status: string): TestOutcome['result'] {
  if (status === 'skipped') return 'skipped';
  return status === 'expected' ? 'passed' : 'failed';
}

export function readPlaywrightReport(report: unknown, repository: string): TestOutcome[] {
  const { config, suites } = report as PlaywrightReport;
  const readSuite = (suite: PlaywrightSuite, groups: readonly string[]): TestOutcome[] => [
    ...suite.specs.flatMap(({ title, tests }) =>
      tests.map(({ expectedStatus, status }) => ({
        file: relative(repository, join(config.rootDir, suite.file)),
        name: [...groups, title].join(' › '),
        result: resultOf(status),
        isExpectedToFail: expectedStatus === 'failed',
      })),
    ),
    ...(suite.suites ?? []).flatMap((inner) => readSuite(inner, [...groups, inner.title])),
  ];
  // The outermost suite is the file itself, its title says nothing new.
  return suites.flatMap((suite) => readSuite(suite, []));
}
