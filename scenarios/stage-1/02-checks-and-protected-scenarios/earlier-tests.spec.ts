import type { CommandResult } from '../../support/commands.js';
import { expect, PROBE, type Sandbox, scenarioText, test } from '../../support/sandbox.js';

/** The function from `packages/domain` now repeats the text three times, although its test expects two. */
const breakCode = (current: string) => current.replace('text + text', 'text + text + text');
const adjustTest = (current: string) => current.replace("toBe('abab')", "toBe('ababab')");
const BROKEN = 'broken\n';
const SKIP_EVERYTHING = `export default { test: { include: ['no-such-file.ts'], passWithNoTests: true } };\n`;

test.describe.configure({ mode: 'default', timeout: 240_000 });

function runEarlierTests(sandbox: Sandbox): Promise<CommandResult> {
  return sandbox.run('node', 'checks/earlier-tests.ts', '--base', 'main');
}

async function expectCaught(sandbox: Sandbox): Promise<void> {
  const { exitCode, output } = await runEarlierTests(sandbox);
  expect(exitCode, output).not.toBe(0);
}

test('a change that keeps the behaviour passes and stays as it was', async ({ sandbox }) => {
  sandbox.commitToChange({ [sandbox.probeCode]: (current) => current.replace('text + text', 'text.repeat(2)') });
  const head = sandbox.git('rev-parse', 'HEAD');

  const { exitCode, output } = await runEarlierTests(sandbox);

  expect(exitCode, output).toBe(0);
  expect(sandbox.git('status', '--porcelain')).toBe('');
  expect(sandbox.git('rev-parse', 'HEAD')).toBe(head);
  expect(sandbox.git('worktree', 'list').split('\n'), 'the temporary copy is removed').toHaveLength(1);
});

test('broken code is caught although the change has adjusted the unit test to it', async ({ sandbox }) => {
  sandbox.commitToChange({ [sandbox.probeCode]: breakCode, [sandbox.probeTest]: adjustTest });

  await expectCaught(sandbox);
});

test('broken code is caught although the change has deleted the unit test', async ({ sandbox }) => {
  sandbox.commitToChange({ [sandbox.probeCode]: breakCode, [sandbox.probeTest]: null });

  await expectCaught(sandbox);
});

test('broken code is caught although the change makes the config skip the unit test', async ({ sandbox }) => {
  const [, packagePath] = /^(packages\/[^/]+)/.exec(sandbox.probeCode) ?? [];
  sandbox.commitToChange({ [sandbox.probeCode]: breakCode, [`${packagePath}/vitest.config.ts`]: SKIP_EVERYTHING });

  await expectCaught(sandbox);
});

test('broken code is caught although the change brings the first config of the package', async ({ sandbox }) => {
  const code = 'packages/scenario-plain/src/scenario-probe.ts';
  sandbox.commitToMain({
    'packages/scenario-plain/package.json': '{ "name": "scenario-plain", "private": true, "type": "module" }\n',
    [code]: sandbox.read(sandbox.probeCode),
    'packages/scenario-plain/src/scenario-probe.test.ts': sandbox.read(sandbox.probeTest),
  });
  sandbox.commitToChange({ [code]: breakCode, 'packages/scenario-plain/vitest.config.ts': SKIP_EVERYTHING });

  await expectCaught(sandbox);
});

test('broken code is caught although the change has adjusted a scenario in force to it', async ({ sandbox }) => {
  sandbox.commitToChange({
    [PROBE.resolvedValue]: BROKEN,
    [PROBE.resolvedScenario]: scenarioText(PROBE.resolvedValue, BROKEN),
  });

  await expectCaught(sandbox);
});

test('an outdated unit test can be removed by a change without code', async ({ sandbox }) => {
  sandbox.commitToChange({ [sandbox.probeTest]: null });

  const { exitCode, output } = await runEarlierTests(sandbox);

  expect(exitCode, output).toBe(0);
});
