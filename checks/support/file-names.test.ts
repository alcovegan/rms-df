import { expect, test } from 'vitest';

import { isTestFile, isUnitTest } from './file-names.ts';

test.each([
  'packages/domain/src/price.test.ts',
  'packages/domain/src/price.cases.ts',
  'packages/domain/src/price.cases.json',
  'scripts/dev/test-support/docker',
  'apps/server/src/__snapshots__/app.test.ts.snap',
])('%s belongs to the unit tests', (path) => {
  expect(isTestFile(path)).toBe(true);
});

test.each(['packages/domain/src/price.ts', 'apps/server/src/test-support.ts', 'scenarios/support/price.cases.ts', 'cases.ts'])(
  '%s does not',
  (path) => {
    expect(isTestFile(path)).toBe(false);
  },
);

test('only files with tests are run', () => {
  expect(isUnitTest('packages/domain/src/price.test.ts')).toBe(true);
  expect(isUnitTest('tests/anywhere.spec.tsx')).toBe(true);
  expect(isUnitTest('packages/domain/src/price.cases.ts')).toBe(false);
  expect(isUnitTest('scenarios/stage-1/01-first/a.spec.ts')).toBe(false);
});
