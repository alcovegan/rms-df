import { describe, expect, test } from 'vitest';

import { findOffenders, hasCode } from './protection.ts';
import type { ChangedFile, Tree } from './tree.ts';

const CODE: ChangedFile = { path: 'apps/server/src/app.ts', status: 'edited' };
const NOTHING = treeOf({});

function treeOf(files: Readonly<Record<string, string>>): Tree {
  return { files: new Set(Object.keys(files)), read: (path) => files[path] ?? '' };
}

function offendersNextToCode(file: ChangedFile, filesBefore: readonly string[] = []): string[] {
  const before = treeOf(Object.fromEntries(filesBefore.map((path) => [path, ''])));
  return findOffenders([CODE, file], before, NOTHING);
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
  '.pnpmfile.cjs',
  '.gitignore',
  // On a Mac it is the same file as checks/lint.ts.
  'Checks/lint.ts',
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

  expect(findOffenders(files, NOTHING, NOTHING)).toEqual([]);
  expect(hasCode(files, NOTHING)).toBe(false);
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

test('tests with their data and helpers are not code', () => {
  const tests: ChangedFile[] = [
    { path: 'packages/domain/src/price.test.ts', status: 'deleted' },
    { path: 'packages/domain/src/price.cases.ts', status: 'edited' },
    { path: 'scripts/dev/test-support/docker', status: 'edited' },
    { path: 'GLOSSARY.md', status: 'edited' },
  ];

  expect(hasCode(tests, NOTHING)).toBe(false);
  expect(findOffenders(tests, NOTHING, NOTHING)).toEqual([]);
  expect(hasCode([...tests, CODE], NOTHING)).toBe(true);
});

describe('tickets', () => {
  const path = '.scratch/stage-1/issues/03-till.md';
  const open = '**Status:** ready-for-agent\n\n- [ ] Критерий\n';
  const resolved = '**Status:** resolved\n\n- [x] Критерий\n';

  function offendersOf(before: string, after: string | undefined, otherFiles: readonly ChangedFile[] = [CODE]): string[] {
    const ticket: ChangedFile = { path, status: after === undefined ? 'deleted' : 'edited' };
    return findOffenders([...otherFiles, ticket], treeOf({ [path]: before }), treeOf(after === undefined ? {} : { [path]: after }));
  }

  test('progress is allowed together with code, other words are not', () => {
    expect(offendersOf(open, resolved)).toEqual([]);
    expect(offendersOf(open, open.replace('Критерий', 'Критерий попроще'))).toEqual([path]);
    expect(offendersOf(open, open.replace('Критерий', 'Критерий попроще'), [])).toEqual([]);
  });

  test.each([
    ['with code', [CODE]],
    ['without code', []],
  ])('a resolved ticket is never opened again or deleted, %s', (_what, otherFiles) => {
    expect(offendersOf(resolved, open, otherFiles)).toEqual([path]);
    expect(offendersOf(resolved, undefined, otherFiles)).toEqual([path]);
    expect(offendersOf(resolved, `${resolved}\nБез сценариев: только документы\n`, [])).toEqual([]);
  });

  test('a new ticket is not allowed together with code', () => {
    expect(offendersNextToCode({ path, status: 'added' })).toEqual([path]);
  });
});
