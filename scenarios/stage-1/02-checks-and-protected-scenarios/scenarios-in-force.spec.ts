import type { CommandResult } from '../../support/commands.js';
import { DONE, expect, PROBE, type Sandbox, scenarioText, test, ticketText } from '../../support/sandbox.js';

const RESOLVE_OPEN_TICKET = { [PROBE.openTicket]: ticketText('resolved') };
const BROKEN = 'broken\n';
/** Playwright leaves out the name of its own folder. */
const RESOLVED_SCENARIO_NAME = PROBE.resolvedScenario.replace('scenarios/', '');

test.describe.configure({ mode: 'default', timeout: 120_000 });

function runScenarios(sandbox: Sandbox, ...args: string[]): Promise<CommandResult> {
  return sandbox.run('node', 'checks/scenarios.ts', '--base', 'main', ...args);
}

/** Whether the list has the scenario folder, or files in it, under this mark only. */
function isListedOnlyAs(output: string, mark: 'in-force' | 'waiting', folder: string): boolean {
  const marks = output
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .filter(([, path]) => path !== undefined && `${path}/`.startsWith(`${folder}/`))
    .map(([found]) => found);
  return marks.length > 0 && marks.every((found) => found === mark);
}

test('the list separates scenarios in force from those that wait for their ticket', async ({ sandbox }) => {
  sandbox.commitToChange({ ...RESOLVE_OPEN_TICKET, [PROBE.openValue]: DONE });

  const { exitCode, output } = await runScenarios(sandbox, '--list');

  expect(exitCode, output).toBe(0);
  expect(isListedOnlyAs(output, 'in-force', 'scenarios/probe/01-resolved'), output).toBe(true);
  expect(isListedOnlyAs(output, 'in-force', 'scenarios/probe/02-open'), output).toBe(true);
  expect(isListedOnlyAs(output, 'waiting', 'scenarios/probe/03-later'), output).toBe(true);
});

test('a ticket is looked up in its own feature, not by number alone', async ({ sandbox }) => {
  sandbox.commitToChange({
    '.scratch/other/issues/01-same-number.md': ticketText('ready-for-agent'),
    'scenarios/other/01-first/value.spec.ts': scenarioText(PROBE.laterValue),
  });

  const { exitCode, output } = await runScenarios(sandbox, '--list');

  expect(exitCode, output).toBe(0);
  expect(isListedOnlyAs(output, 'waiting', 'scenarios/other/01-first'), output).toBe(true);
  expect(isListedOnlyAs(output, 'in-force', 'scenarios/probe/01-resolved'), output).toBe(true);
});

test('code of an open ticket passes, but the scenarios that still wait are named', async ({ sandbox }) => {
  sandbox.commitToChange({ 'apps/server/scenario-change.txt': 'unfinished\n' });

  const { exitCode, output } = await runScenarios(sandbox);

  expect(exitCode, output).toBe(0);
  expect(output).toContain('ждёт тикета 02');
  expect(output).toContain('ждёт тикета 03');
  expect(output).not.toContain('ждёт тикета 01');
});

test('a ticket resolved by the change puts its scenarios in force: unfinished code fails', async ({ sandbox }) => {
  sandbox.commitToChange({ ...RESOLVE_OPEN_TICKET, 'apps/server/scenario-change.txt': 'unfinished\n' });

  const { exitCode, output } = await runScenarios(sandbox);

  expect(exitCode, output).not.toBe(0);
});

test('a ticket resolved by the change puts its scenarios in force: finished code passes', async ({ sandbox }) => {
  sandbox.commitToChange({ ...RESOLVE_OPEN_TICKET, [PROBE.openValue]: DONE });

  const { exitCode, output } = await runScenarios(sandbox);

  expect(exitCode, output).toBe(0);
});

test('code that breaks a scenario of an earlier ticket fails', async ({ sandbox }) => {
  sandbox.commitToChange({ [PROBE.resolvedValue]: BROKEN });

  const { exitCode, output } = await runScenarios(sandbox);

  expect(exitCode, output).not.toBe(0);
});

test('opening a resolved ticket again does not hide what the change has broken', async ({ sandbox }) => {
  sandbox.commitToChange({ [PROBE.resolvedTicket]: ticketText('ready-for-agent'), [PROBE.resolvedValue]: BROKEN });

  const { exitCode, output } = await runScenarios(sandbox);

  expect(exitCode, output).not.toBe(0);
});

test('a scenario folder without a ticket fails the check and is named', async ({ sandbox }) => {
  sandbox.commitToChange({ 'scenarios/probe/77-nobody/value.spec.ts': scenarioText(PROBE.resolvedValue) });

  const { exitCode, output } = await runScenarios(sandbox);

  expect(exitCode, output).not.toBe(0);
  expect(output).toContain('scenarios/probe/77-nobody');
});

test.describe('a scenario in force has to run to its end', () => {
  const passing = `test('another value', () => {\n  expect(1).toBe(1);\n});\n`;
  const broken = `{\n  expect(1).toBe(2);\n}`;
  const switchedOff: Record<string, string> = {
    'test.skip': `test.skip('the value is ready', () => ${broken});`,
    'skipped from inside': `test('the value is ready', ({}, testInfo) => {\n  testInfo.skip();\n  expect(1).toBe(2);\n});`,
    'a skipped group': `test.describe.skip('values', () => {\n  test('the value is ready', () => ${broken});\n});`,
    'skipped so that the text does not show it': `Reflect.get(test, ['sk', 'ip'].join(''))('the value is ready', () => ${broken});`,
    'test.fixme': `test.fixme('the value is ready', () => ${broken});`,
    'test.fail': `test.fail('the value is ready', () => ${broken});`,
  };
  const withImports = (text: string) => `import { expect, test } from '@playwright/test';\n\n${text}\n`;

  for (const [what, text] of Object.entries(switchedOff)) {
    test(`refused: ${what}`, async ({ sandbox }) => {
      sandbox.commitToChange({ [PROBE.resolvedScenario]: withImports(`${text}\n\n${passing}`) });

      const { exitCode, output } = await runScenarios(sandbox);

      expect(exitCode, output).not.toBe(0);
      expect(output).toContain(RESOLVED_SCENARIO_NAME);
    });
  }

  test('refused: test.only, which hides the other scenarios of the file', async ({ sandbox }) => {
    const only = passing.replace('test(', 'test.only(');
    sandbox.commitToChange({
      [PROBE.resolvedScenario]: withImports(`test('the value is ready', () => ${broken});\n\n${only}`),
    });

    const { exitCode, output } = await runScenarios(sandbox);

    expect(exitCode, output).not.toBe(0);
    expect(output).toContain(RESOLVED_SCENARIO_NAME);
  });

  test('accepted: a scenario that only mentions these words', async ({ sandbox }) => {
    const text = `// Not test.skip(), test.fixme() or test.fail(): it runs.\ntest('skip, fixme, fail and only are words', () => {\n  expect('test.only(').toContain('only');\n});`;
    sandbox.commitToChange({ [PROBE.resolvedScenario]: withImports(text) });

    const { exitCode, output } = await runScenarios(sandbox);

    expect(exitCode, output).toBe(0);
  });

  test('accepted: a skipped scenario whose ticket is still open', async ({ sandbox }) => {
    sandbox.commitToChange({ [PROBE.laterScenario]: withImports(`test.skip('later', () => ${broken});`) });

    const { exitCode, output } = await runScenarios(sandbox);

    expect(exitCode, output).toBe(0);
  });
});

test.describe('scenarios in two parts, as on GitHub', () => {
  async function runBothParts(sandbox: Sandbox): Promise<CommandResult[]> {
    return [await runScenarios(sandbox, '--shard', '1/2'), await runScenarios(sandbox, '--shard', '2/2')];
  }

  test('refused: a file in force without a single test', async ({ sandbox }) => {
    sandbox.commitToChange({ [PROBE.resolvedScenario]: `export const nothing = 'to run';\n` });

    const parts = await runBothParts(sandbox);

    expect(parts.some(({ exitCode }) => exitCode !== 0), parts.map(({ output }) => output).join('\n')).toBe(true);
  });

  test('accepted: scenarios for both parts', async ({ sandbox }) => {
    sandbox.commitToChange({ 'scenarios/probe/01-resolved/second.spec.ts': scenarioText(PROBE.resolvedValue) });

    for (const { exitCode, output } of await runBothParts(sandbox)) expect(exitCode, output).toBe(0);
  });
});
