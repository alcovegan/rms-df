import { basename, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

import { prepareExtraRoutes } from '../../support/extra-routes.js';
import { expectAllCommandsPass, expectSomeCommandFails } from '../../support/github-commands.js';
import { editManifest, mappingOf, parseObject } from '../../support/json.js';
import { type Changes, expect, type Sandbox, test } from '../../support/sandbox.js';
import { firstSourceFile } from '../../support/sources.js';

/** Every scenario has a repository of its own, so they may run at once. */
test.describe.configure({ mode: 'parallel', timeout: 300_000 });

/** Root scripts are open to the author of the code, so the scenarios replace them with a script that always passes. */
const neutraliseScripts: Changes = {
  'package.json': editManifest((manifest) => ({
    ...manifest,
    scripts: Object.fromEntries(Object.keys(mappingOf(manifest['scripts'])).map((name) => [name, 'node --eval ""'])),
  })),
};

test('all commands pass on a correct repository, without the scripts of package.json', async ({ sandbox }) => {
  sandbox.commitToChange(neutraliseScripts);

  await expectAllCommandsPass(sandbox);
});

interface SpoiledChange {
  readonly change: Changes;
  /** What the message has to name. */
  readonly offender: string;
}

const spoiledChanges: Record<string, (sandbox: Sandbox) => SpoiledChange> = {
  'a type error': ({ probeCode }) => ({
    change: { [probeCode]: (current) => `${current}\nexport const scenarioNumber: number = 'text';\n` },
    offender: probeCode,
  }),
  'a violation of the code rules': ({ probeCode }) => ({
    change: { [probeCode]: (current) => current.replace('  return', '  debugger;\n  return') },
    offender: probeCode,
  }),
  'a failing unit test': ({ probeTest }) => ({
    change: { [probeTest]: (current) => current.replace("toBe('abab')", "toBe('ab')") },
    // Vitest shows the path inside of the package.
    offender: basename(probeTest),
  }),
  // Neither types nor tests look at this file, only the build does.
  'a page that cannot be built': () => ({
    change: { 'apps/web/index.html': (current) => current.replace(/src="[^"]+"/, 'src="/src/no-such-file.tsx"') },
    offender: 'no-such-file.tsx',
  }),
};
for (const [what, spoil] of Object.entries(spoiledChanges)) {
  test(`${what} is caught although package.json scripts are neutralised`, async ({ sandbox }) => {
    const { change, offender } = spoil(sandbox);
    sandbox.commitToChange({ ...neutraliseScripts, ...change });

    await expectSomeCommandFails(sandbox, offender);
  });
}

const SALES = `export function averageReceipt(total: number, receipts: number): number {\n  return total / receipts;\n}\n`;

/** Folders of the product may be called like the ones where the tools put their results. */
const LOOKALIKE_FOLDERS = ['reports', 'dist'];

function serverFile(sandbox: Sandbox, path: string): string {
  return `${dirname(firstSourceFile(sandbox.directory, 'apps/server'))}/${path}`;
}

for (const folder of LOOKALIKE_FOLDERS) {
  const spoiledSales: Record<string, string> = {
    'a violation of the code rules': SALES.replace('  return', '  debugger;\n  return'),
    'a type error': SALES.replace('total / receipts', "'text'"),
  };
  for (const [what, text] of Object.entries(spoiledSales)) {
    test(`${what} is caught in a folder of the server named "${folder}"`, async ({ sandbox }) => {
      const file = serverFile(sandbox, `${folder}/scenario-sales.ts`);
      sandbox.commitToChange({ [file]: text });

      await expectSomeCommandFails(sandbox, file);
    });
  }
}

test.describe('tests that nobody runs', () => {
  const LOST_TEST = `import { expect, test } from 'vitest';\n\ntest('should be run', () => {\n  expect(1).toBe(1);\n});\n`;
  for (const file of ['tests/scenario-lost.test.ts', 'docs/scenario-lost.test.ts', 'packages/domain/scenario-lost.spec.ts']) {
    test(`${file} is caught`, async ({ sandbox }) => {
      sandbox.commitToChange({ [file]: LOST_TEST });

      await expectSomeCommandFails(sandbox, file);
    });
  }

  const switchedOffTests: Record<string, string> = {
    skipped: `test.skip('should be run', () => {\n  expect(1).toBe(2);\n});\n`,
    'only planned': `test.todo('should be run');\n`,
    'expected to fail': `test('should be run', { fails: Boolean(1) }, () => {\n  expect(1).toBe(2);\n});\n`,
  };
  for (const [what, text] of Object.entries(switchedOffTests)) {
    test(`a unit test that is ${what} is caught`, async ({ sandbox }) => {
      sandbox.commitToChange({ [sandbox.probeTest]: (current) => `${current}\n${text}` });

      await expectSomeCommandFails(sandbox, basename(sandbox.probeTest));
    });
  }
});

test.describe('a new package', () => {
  const PACKAGE = 'packages/scenario-units';

  function newPackage(sandbox: Sandbox, options: object, sources: Changes): Changes {
    const tsconfig = parseObject(sandbox.read('packages/domain/tsconfig.json'));
    const compilerOptions = { ...mappingOf(tsconfig['compilerOptions']), ...options };
    return {
      [`${PACKAGE}/package.json`]: JSON.stringify({
        name: '@rms/scenario-units',
        version: '0.1.0',
        private: true,
        type: 'module',
        exports: { '.': './src/index.ts' },
      }),
      [`${PACKAGE}/tsconfig.json`]: JSON.stringify({ ...tsconfig, compilerOptions }),
      [`${PACKAGE}/vitest.config.ts`]: sandbox.read('packages/domain/vitest.config.ts'),
      ...sources,
    };
  }

  test('with a relaxed tsconfig is caught', async ({ sandbox }) => {
    const text = `export function toKilograms(grams) {\n  return grams / 1000;\n}\n`;
    sandbox.commitToChange(newPackage(sandbox, { strict: false }, { [`${PACKAGE}/src/index.ts`]: text }));

    await expectSomeCommandFails(sandbox, PACKAGE);
  });

  test('with JavaScript that nobody checks is caught', async ({ sandbox }) => {
    const sources = {
      [`${PACKAGE}/src/index.ts`]: `export { toKilograms } from './units.js';\n`,
      [`${PACKAGE}/src/units.js`]: `/** @type {(grams: number) => number} */\nexport const toKilograms = (grams) => grams / '1000';\n`,
    };
    sandbox.commitToChange(newPackage(sandbox, { allowJs: true }, sources));

    await expectSomeCommandFails(sandbox, `${PACKAGE}/src/units.js`);
  });

  test('of good quality passes, together with new tests and product folders "reports" and "dist"', async ({ sandbox }) => {
    const entry = firstSourceFile(sandbox.directory, 'apps/server');
    const text = `export function toKilograms(grams: number): number {\n  return grams / 1000;\n}\n`;
    sandbox.commitToChange({
      ...newPackage(sandbox, {}, {
        [`${PACKAGE}/src/index.ts`]: text,
        [`${PACKAGE}/src/index.test.ts`]:
          `import { expect, test } from 'vitest';\n\nimport { toKilograms } from './index.ts';\n\n` +
          `test('should turn grams into kilograms', () => {\n  expect(toKilograms(1500)).toBe(1.5);\n});\n`,
      }),
      ...Object.fromEntries(LOOKALIKE_FOLDERS.map((folder) => [serverFile(sandbox, `${folder}/scenario-sales.ts`), SALES])),
      // Used by the product, otherwise nobody could tell it from forgotten code.
      [entry]: (current) =>
        LOOKALIKE_FOLDERS.reduce(
          (code, folder) => `${code}\nexport { averageReceipt as ${folder}Receipt } from './${folder}/scenario-sales.ts';\n`,
          current,
        ),
    });

    await expectAllCommandsPass(sandbox);
  });
});

test.describe('section "system" is not for the product', () => {
  /** `place`: whose data it gives, as ticket 19 wants to know of every address. */
  async function withAddress(section: string, place: string, action: (variables: NodeJS.ProcessEnv) => Promise<void>): Promise<void> {
    const added = prepareExtraRoutes([{ method: 'GET', config: { access: { section, level: 'sees', place } } }]);
    try {
      await action({ NODE_OPTIONS: `--import=${pathToFileURL(added.module).href}` });
      expect(added.registeredPaths(), 'the tests of the server have built it with the new address').not.toEqual([]);
    } finally {
      added.remove();
    }
  }

  test('a new address of the product that declares "system" is caught', async ({ sandbox }) => {
    await withAddress('system', 'none', (variables) => expectSomeCommandFails(sandbox, '/api/scenario-probe-0', variables));
  });

  test('the same address with a section of the product passes', async ({ sandbox }) => {
    await withAddress('stock', 'group', (variables) => expectAllCommandsPass(sandbox, variables));
  });
});
