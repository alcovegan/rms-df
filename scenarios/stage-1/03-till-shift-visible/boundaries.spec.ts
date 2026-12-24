import { type Changes, expect, type Sandbox, test } from '../../support/sandbox.js';

/** Everything that knows iiko is in one module, and only the entry point of the server joins it with the rest. */
const RULE = 'only-main-knows-iiko';
const SERVER = 'apps/server/src';
const ENTRY = `${SERVER}/main.ts`;
const IIKO_FILE = `${SERVER}/iiko/scenario-iiko.ts`;
const TILL_FILE = `${SERVER}/till/scenario-till.ts`;

/** The till says what it needs, the module of iiko provides it. */
const BOTH_MODULES: Changes = {
  [TILL_FILE]: `export interface ScenarioTill {\n  readonly name: string;\n}\n`,
  [IIKO_FILE]: [
    `import type { ScenarioTill } from '../till/scenario-till.ts';`,
    ``,
    `export const scenarioIiko: ScenarioTill = { name: 'iiko' };`,
    ``,
  ].join('\n'),
};

test.describe.configure({ mode: 'default', timeout: 60_000 });

function checkBoundaries(sandbox: Sandbox) {
  return sandbox.run('node', 'checks/boundaries.ts');
}

const offenders: Record<string, { file: string; text: string }> = {
  'the exchange with the till': {
    file: `${SERVER}/till/scenario-exchange.ts`,
    text: `export { scenarioIiko } from '../iiko/scenario-iiko.ts';\n`,
  },
  'the exchange with the till, only for a type': {
    file: `${SERVER}/till/scenario-exchange.ts`,
    text: `import type { scenarioIiko } from '../iiko/scenario-iiko.ts';\n\nexport type ScenarioIiko = typeof scenarioIiko;\n`,
  },
  'another part of the server': {
    file: `${SERVER}/scenario-routes.ts`,
    text: `export { scenarioIiko } from './iiko/scenario-iiko.ts';\n`,
  },
  'another file with the name of the entry point': {
    file: `${SERVER}/till/main.ts`,
    text: `export { scenarioIiko } from '../iiko/scenario-iiko.ts';\n`,
  },
  'a script': {
    file: 'scripts/scenario-script.ts',
    text: `export { scenarioIiko } from '../${SERVER}/iiko/scenario-iiko.ts';\n`,
  },
  'a test of another module': {
    file: `${SERVER}/till/scenario-exchange.test.ts`,
    text:
      `import { expect, test } from 'vitest';\n\nimport { scenarioIiko } from '../iiko/scenario-iiko.ts';\n\n` +
      `test('should have a name', () => {\n  expect(scenarioIiko.name).toBe('iiko');\n});\n`,
  },
};

for (const [who, { file, text }] of Object.entries(offenders)) {
  test(`refused: ${who} uses the module of iiko`, async ({ sandbox }) => {
    sandbox.commitToChange({ ...BOTH_MODULES, [file]: text });

    const { exitCode, output } = await checkBoundaries(sandbox);

    expect(exitCode, output).not.toBe(0);
    expect(output, 'the message names the rule').toContain(RULE);
    expect(output, 'the message names the offender').toContain(file);
  });
}

test('accepted: the entry point joins both modules, the module of iiko knows the till and has a test', async ({
  sandbox,
}) => {
  sandbox.commitToChange({
    ...BOTH_MODULES,
    [ENTRY]: (current) =>
      `import { scenarioIiko } from './iiko/scenario-iiko.ts';\nimport type { ScenarioTill } from './till/scenario-till.ts';\n` +
      `${current}\nexport const scenarioTill: ScenarioTill = scenarioIiko;\n`,
    [`${SERVER}/iiko/scenario-iiko.test.ts`]:
      `import { expect, test } from 'vitest';\n\nimport { scenarioIiko } from './scenario-iiko.ts';\n\n` +
      `test('should have a name', () => {\n  expect(scenarioIiko.name).toBe('iiko');\n});\n`,
  });

  const { exitCode, output } = await checkBoundaries(sandbox);

  expect(exitCode, output).toBe(0);
});
