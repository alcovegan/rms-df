import { describe, expect, test } from 'vitest';

import { type ChangedFile, findOffenders } from './protection.ts';

const CODE: ChangedFile = { path: 'apps/server/src/app.ts', status: 'edited' };

function offendersNextToCode(file: ChangedFile, filesBefore: readonly string[] = []): string[] {
  return findOffenders([CODE, file], new Set(filesBefore));
}

test.each([
  'scenarios/stage-1/01-empty-system/ports.spec.ts',
  'scenarios/README.md',
  'checks/lint.ts',
  '.github/workflows/checks.yml',
  '.scratch/technology/spec.md',
  'docs/adr/0002-venue.md',
  'GLOSSARY.md',
  'CLAUDE.md',
  'playwright.config.ts',
  'vitest.config.ts',
  '.oxlintrc.json',
  '.dependency-cruiser.cjs',
  'stryker.config.json',
  'tsconfig.base.json',
  'scripts/tsconfig.json',
  'packages/domain/vitest.config.ts',
])('%s may not be edited together with code', (path) => {
  expect(offendersNextToCode({ path, status: 'edited' })).toEqual([path]);
});

test.each(['README.md', 'docs/architecture.md', 'package.json', 'apps/web/vite.config.ts'])(
  '%s may be edited together with code',
  (path) => {
    expect(offendersNextToCode({ path, status: 'edited' })).toEqual([]);
  },
);

test('protected files without code are nobody to blame, ordinary documents do not count as code', () => {
  const files: ChangedFile[] = [
    { path: 'GLOSSARY.md', status: 'edited' },
    { path: 'scenarios/stage-1/02-checks/new.spec.ts', status: 'added' },
    { path: 'README.md', status: 'edited' },
  ];

  expect(findOffenders(files, new Set())).toEqual([]);
});

describe('new configs of a package', () => {
  test.each(['apps/training-site/tsconfig.json', 'packages/units/vitest.config.ts'])('%s is allowed', (path) => {
    expect(offendersNextToCode({ path, status: 'added' })).toEqual([]);
  });

  test('a second Vitest config is not: Vitest would take it instead of the first one', () => {
    const second = 'packages/domain/vitest.config.js';

    expect(offendersNextToCode({ path: second, status: 'added' }, ['packages/domain/vitest.config.ts'])).toEqual([second]);
  });

  test.each(['tsconfig.new.json', 'packages/domain/src/tsconfig.json', 'apps/web/.oxlintrc.json', 'apps/web/oxlint.config.ts'])(
    '%s is not a config of a package',
    (path) => {
      expect(offendersNextToCode({ path, status: 'added' })).toEqual([path]);
    },
  );
});

describe('tickets', () => {
  const path = '.scratch/stage-1/issues/03-till.md';
  const open = '**Status:** ready-for-agent\n\n- [ ] Критерий\n';
  const resolved = '**Status:** resolved\n\n- [x] Критерий\n';

  test('progress is allowed together with code', () => {
    expect(offendersNextToCode({ path, status: 'edited', ticket: { before: open, after: resolved } })).toEqual([]);
  });

  test('opening a resolved ticket again is not', () => {
    expect(offendersNextToCode({ path, status: 'edited', ticket: { before: resolved, after: open } })).toEqual([path]);
  });

  test('a new ticket is not', () => {
    expect(offendersNextToCode({ path, status: 'added' })).toEqual([path]);
  });
});
