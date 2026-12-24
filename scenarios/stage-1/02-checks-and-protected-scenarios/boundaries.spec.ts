import { dirname, relative } from 'node:path';

import { editManifest, mappingOf, parseObject, textOf } from '../../support/json.js';
import { expect, type Sandbox, test } from '../../support/sandbox.js';
import { firstSourceFile } from '../../support/sources.js';

const TILL = 'apps/training-till';

test.describe.configure({ mode: 'default', timeout: 60_000 });

function packageName(sandbox: Sandbox, packagePath: string): string {
  const name = textOf(parseObject(sandbox.read(`${packagePath}/package.json`))['name']);
  if (name === '') throw new Error(`${packagePath} has no name`);
  return name;
}

/** How a file refers to another one without the name of its package. Node runs the sources, so the ending stays. */
function relativeImport(from: string, to: string): string {
  return relative(dirname(from), to);
}

async function expectBoundaryBroken(sandbox: Sandbox, file: string): Promise<void> {
  const { exitCode, output } = await sandbox.run('node', 'checks/boundaries.ts');
  expect(exitCode, output).not.toBe(0);
  expect(output, 'the message names the offender').toContain(file);
}

const importsOfRms: Record<string, (sandbox: Sandbox, tillFile: string) => string> = {
  'by the name of the package': (sandbox) =>
    `import * as scenarioProbe from '${packageName(sandbox, 'packages/domain')}';\nexport { scenarioProbe };`,
  'by a relative path': (sandbox, tillFile) =>
    `import * as scenarioProbe from '${relativeImport(tillFile, sandbox.probeCode)}';\nexport { scenarioProbe };`,
  'by a relative path to the server': (sandbox, tillFile) =>
    `import * as scenarioProbe from '${relativeImport(tillFile, firstSourceFile(sandbox.directory, 'apps/server'))}';\n` +
    `export { scenarioProbe };`,
  'only for a type': (sandbox, tillFile) =>
    `import type { repeatTwice } from '${relativeImport(tillFile, sandbox.probeCode)}';\n` +
    `export type ScenarioProbe = typeof repeatTwice;`,
  'only for a type, by the name of the package': (sandbox) =>
    `import type * as scenarioProbe from '${packageName(sandbox, 'packages/domain')}';\n` +
    `export type ScenarioProbe = typeof scenarioProbe;`,
  'while the program runs': (sandbox, tillFile) =>
    `export const scenarioProbe = () => import('${relativeImport(tillFile, sandbox.probeCode)}');`,
};

for (const [how, importOf] of Object.entries(importsOfRms)) {
  test(`the training till may not import code of RMS ${how}`, async ({ sandbox }) => {
    const tillFile = firstSourceFile(sandbox.directory, TILL);
    sandbox.commitToChange({ [tillFile]: (current) => `${current}\n${importOf(sandbox, tillFile)}\n` });

    await expectBoundaryBroken(sandbox, tillFile);
  });
}

for (const kind of ['dependencies', 'devDependencies']) {
  test(`the training till may not list a package of RMS in its ${kind}`, async ({ sandbox }) => {
    const name = packageName(sandbox, 'packages/domain');
    sandbox.commitToChange({
      [`${TILL}/package.json`]: editManifest((manifest) => ({
        ...manifest,
        [kind]: { ...mappingOf(manifest[kind]), [name]: 'workspace:*' },
      })),
    });

    await expectBoundaryBroken(sandbox, TILL);
  });
}

test('the rules of calculation do not depend on the server', async ({ sandbox }) => {
  const serverFile = firstSourceFile(sandbox.directory, 'apps/server');
  sandbox.commitToChange({
    [sandbox.probeCode]: (current) =>
      `import * as scenarioProbe from '${relativeImport(sandbox.probeCode, serverFile)}';\n` +
      `${current}\nexport { scenarioProbe };\n`,
  });

  await expectBoundaryBroken(sandbox, sandbox.probeCode);
});

test('the repository as it is passes', async ({ sandbox }) => {
  const { exitCode, output } = await sandbox.run('node', 'checks/boundaries.ts');

  expect(exitCode, output).toBe(0);
});

test('the training till may use its own files and Node', async ({ sandbox }) => {
  const tillFile = firstSourceFile(sandbox.directory, TILL);
  sandbox.commitToChange({
    [`${dirname(tillFile)}/scenario-own.ts`]:
      `import { hostname } from 'node:os';\n\nexport const scenarioHost = hostname();\n`,
    [tillFile]: (current) => `${current}\nexport { scenarioHost } from './scenario-own.ts';\n`,
  });

  const { exitCode, output } = await sandbox.run('node', 'checks/boundaries.ts');

  expect(exitCode, output).toBe(0);
});
