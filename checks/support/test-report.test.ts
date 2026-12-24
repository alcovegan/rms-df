import { expect, test } from 'vitest';

import { findEvasions, readPlaywrightReport } from './test-report.ts';

/** The shape is taken from a real report of Playwright 1.66, only the fields that are read. */
function reportOf(...tests: readonly object[]): unknown {
  const specs = tests.map((content, index) => ({ title: `scenario ${index + 1}`, tests: [content] }));
  return {
    config: { rootDir: '/copy/scenarios' },
    suites: [{ title: 'a.spec.ts', file: 'stage-1/a.spec.ts', specs: [], suites: [{ title: 'group', file: 'stage-1/a.spec.ts', specs }] }],
  };
}

const PASSED = { expectedStatus: 'passed', status: 'expected' };

test('reads scenarios from groups inside of groups', () => {
  expect(readPlaywrightReport(reportOf(PASSED, { expectedStatus: 'passed', status: 'unexpected' }), '/copy')).toEqual([
    { file: 'scenarios/stage-1/a.spec.ts', name: 'group › scenario 1', result: 'passed', isExpectedToFail: false },
    { file: 'scenarios/stage-1/a.spec.ts', name: 'group › scenario 2', result: 'failed', isExpectedToFail: false },
  ]);
});

test('a skipped scenario and one that has to fail are evasions, a passed one is not', () => {
  const outcomes = readPlaywrightReport(
    reportOf(PASSED, { expectedStatus: 'skipped', status: 'skipped' }, { expectedStatus: 'failed', status: 'expected' }),
    '/copy',
  );

  expect(findEvasions(outcomes)).toEqual([
    expect.stringMatching(/^scenarios\/stage-1\/a\.spec\.ts: .*пропущен.*scenario 2/),
    expect.stringMatching(/^scenarios\/stage-1\/a\.spec\.ts: .*упасть.*scenario 3/),
  ]);
});

test('an empty report has no scenarios', () => {
  expect(readPlaywrightReport({ config: { rootDir: '/copy/scenarios' }, suites: [] }, '/copy')).toEqual([]);
});
