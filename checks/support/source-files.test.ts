import { expect, test } from 'vitest';

import { findDisabledRules, findHiddenImports, findUsesOfRms } from './source-files.ts';

test.each([
  ['a comment for the next line', '// oxlint' + '-disable-next-line no-debugger'],
  ['the name of the older linter', '/* eslint' + '-disable */'],
  ['a comment for the mutation check', '// Stryker' + ' disable all'],
  ['a comment for the compiler', '// @ts' + '-expect-error it works anyway'],
  ['a test that has to fail', "test.concurrent" + ".fails('works', () => {});"],
  ['an option of a test that has to fail', "test('works', { fails" + ': true }, () => {});'],
])('notices a check that is switched off: %s', (_what, comment) => {
  expect(findDisabledRules(`const a = 1;\n${comment}\nconst b = 2;\n`)).toEqual([2]);
});

test('ordinary comments switch nothing off', () => {
  expect(findDisabledRules('// disable the button while the page is loading\n')).toEqual([]);
});

test.each([
  ['a variable', 'const name = "x";\nawait import(name);'],
  ['a template', '\nawait import(`../${name}`);'],
  ['a loader for CommonJS', '\nconst load = createRequire(import.meta.url);'],
  ['CommonJS', "\nconst x = require('../domain');"],
])('notices an import that hides what it loads: %s', (_what, code) => {
  expect(findHiddenImports(code)).toEqual([2]);
});

test('an import of a plainly named file hides nothing', () => {
  expect(findHiddenImports("await import('./app.ts');\nimport { a } from './a.ts';\nconsole.log(import.meta.url);")).toEqual([]);
});

test.each(["fork('packages/domain/src/index.ts')", "readFileSync('apps/server/src/app.ts')", "x('@rms/domain')"])(
  'notices code of RMS in a training program: %s',
  (code) => {
    expect(findUsesOfRms(code)).toEqual([1]);
  },
);

test('a training program may name itself', () => {
  expect(findUsesOfRms("cwd('apps/training-till')")).toEqual([]);
});
