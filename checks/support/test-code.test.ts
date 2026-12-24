import { expect, test } from 'vitest';

import { findMisplacedTestCode, findPackageEntries } from './test-code.ts';

/** @param imports Files and what each of them imports. */
function graphOf(imports: Readonly<Record<string, readonly string[]>>): unknown {
  return {
    modules: Object.entries(imports).map(([source, targets]) => ({
      source,
      dependencies: targets.map((resolved) => ({ resolved })),
    })),
  };
}

const PRICE = 'packages/domain/src/price.ts';
const PRICE_TEST = 'packages/domain/src/price.test.ts';
const INDEX = 'packages/domain/src/index.ts';
const CASES = 'packages/domain/src/price.cases.ts';

test('code used by the product and data named after its test are fine', () => {
  const graph = graphOf({ [INDEX]: [PRICE], [PRICE]: [], [PRICE_TEST]: [PRICE, CASES], [CASES]: [] });

  expect(findMisplacedTestCode(graph, [])).toEqual([]);
});

test('a file that only tests use has to be named as one of theirs, also if it is used through another file', () => {
  const table = 'packages/domain/src/table.ts';
  const numbers = 'packages/domain/src/numbers.ts';
  const graph = graphOf({ [INDEX]: [], [PRICE_TEST]: [table], [table]: [numbers], [numbers]: [] });

  expect(findMisplacedTestCode(graph, [])).toEqual([
    expect.stringMatching(/^packages\/domain\/src\/table\.ts: /),
    expect.stringMatching(/^packages\/domain\/src\/numbers\.ts: /),
  ]);
});

test('the product may not use the data of tests', () => {
  const graph = graphOf({ [INDEX]: [PRICE], [PRICE]: [CASES], [CASES]: [] });

  expect(findMisplacedTestCode(graph, [])).toEqual([expect.stringMatching(/^packages\/domain\/src\/price\.ts: .*price\.cases\.ts/)]);
});

test('a program that nobody imports is an entry, not a helper of tests', () => {
  expect(findMisplacedTestCode(graphOf({ 'scripts/dev.ts': ['scripts/dev/lock.ts'], 'scripts/dev/lock.ts': [] }), [])).toEqual([]);
});

test('what a package offers to others is code, even if so far only its own tests use it', () => {
  const graph = graphOf({ 'packages/domain/src/index.test.ts': [INDEX], [INDEX]: [PRICE], [PRICE]: [] });

  expect(findMisplacedTestCode(graph, [])).toHaveLength(2);
  expect(findMisplacedTestCode(graph, [INDEX])).toEqual([]);
});

test.each([
  ['one file', { exports: './src/index.ts' }, [INDEX]],
  ['files by name', { exports: { '.': './src/index.ts', './price': './src/price.ts' } }, [INDEX, PRICE]],
  ['files by name and condition', { exports: { '.': { types: './src/index.ts', default: './src/index.ts' } } }, [INDEX, INDEX]],
  ['nothing', {}, []],
])('reads from the manifest of a package that it offers %s', (_what, manifest, entries) => {
  expect(findPackageEntries('packages/domain/package.json', JSON.stringify(manifest))).toEqual(entries);
});
