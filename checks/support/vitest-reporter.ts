import { writeFileSync } from 'node:fs';
import { relative } from 'node:path';

import type { Reporter, TestModule } from 'vitest/node';

import type { TestOutcome } from './test-report.ts';

/** Name of the variable with the file to write to. */
export const REPORT_VARIABLE = 'RMS_TEST_REPORT';

/** Vitest's own JSON report does not tell a passed test from one that was allowed to fail. */
export default class OutcomeReporter implements Reporter {
  onTestRunEnd(modules: readonly TestModule[]): void {
    const file = process.env[REPORT_VARIABLE];
    if (!file) throw new Error(`${REPORT_VARIABLE} is not set`);
    const outcomes = modules.flatMap((module) =>
      [...module.children.allTests()].map((test): TestOutcome => {
        const { state } = test.result();
        return {
          file: relative(process.cwd(), module.moduleId),
          name: test.fullName,
          result: state === 'pending' ? 'skipped' : state,
          isExpectedToFail: test.options.fails === true,
        };
      }),
    );
    writeFileSync(file, JSON.stringify(outcomes));
  }
}
