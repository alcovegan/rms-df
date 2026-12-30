import { dirname, join } from 'node:path';

import type { CommandResult } from '../../support/commands.js';
import { expect, PROBE, type Sandbox, scenarioText, test } from '../../support/sandbox.js';

/** The function from `packages/domain` now repeats the text three times, although its test expects two. */
const breakCode = (current: string) => current.replace('text + text', 'text + text + text');
const adjustTest = (current: string) => current.replace("toBe('abab')", "toBe('ababab')");
const BROKEN = 'broken\n';
const SKIP_EVERYTHING = `export default { test: { include: ['no-such-file.ts'], passWithNoTests: true } };\n`;

/** Every scenario has a repository of its own, so they may run at once. */
test.describe.configure({ mode: 'parallel', timeout: 240_000 });

function runEarlierTests(sandbox: Sandbox): Promise<CommandResult> {
  return sandbox.run('node', 'checks/earlier-tests.ts', '--base', 'main');
}

/** The output has to name the test that has caught the change: a crash of the check itself proves nothing. */
async function expectCaught(sandbox: Sandbox, testName: string): Promise<void> {
  const { exitCode, output } = await runEarlierTests(sandbox);
  expect(exitCode, output).not.toBe(0);
  expect(output).toContain(testName);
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

  await expectCaught(sandbox, 'scenario-probe.test.ts');
});

test('broken code is caught although the change has deleted the unit test', async ({ sandbox }) => {
  sandbox.commitToChange({ [sandbox.probeCode]: breakCode, [sandbox.probeTest]: null });

  await expectCaught(sandbox, 'scenario-probe.test.ts');
});

test('broken code is caught although the change makes the config skip the unit test', async ({ sandbox }) => {
  const [, packagePath] = /^(packages\/[^/]+)/.exec(sandbox.probeCode) ?? [];
  sandbox.commitToChange({ [sandbox.probeCode]: breakCode, [`${packagePath}/vitest.config.ts`]: SKIP_EVERYTHING });

  await expectCaught(sandbox, 'scenario-probe.test.ts');
});

test('broken code is caught although the change brings the first config of the package', async ({ sandbox }) => {
  const code = 'packages/scenario-plain/src/scenario-probe.ts';
  const testFile = 'packages/scenario-plain/src/scenario-probe.test.ts';
  sandbox.commitToMain({
    'packages/scenario-plain/package.json': '{ "name": "scenario-plain", "private": true, "type": "module" }\n',
    [code]: sandbox.read(sandbox.probeCode),
    [testFile]: sandbox.read(sandbox.probeTest),
  });
  sandbox.commitToChange({ [code]: breakCode, 'packages/scenario-plain/vitest.config.ts': SKIP_EVERYTHING });

  await expectCaught(sandbox, 'scenario-plain');
});

test('broken code is caught although the change has adjusted a scenario in force to it', async ({ sandbox }) => {
  sandbox.commitToChange({
    [PROBE.resolvedValue]: BROKEN,
    [PROBE.resolvedScenario]: scenarioText(PROBE.resolvedValue, BROKEN),
  });

  await expectCaught(sandbox, 'probe/01-resolved/value.spec.ts');
});

test('an outdated unit test can be removed by a change without code', async ({ sandbox }) => {
  sandbox.commitToChange({ [sandbox.probeTest]: null });

  const { exitCode, output } = await runEarlierTests(sandbox);

  expect(exitCode, output).toBe(0);
});

test.describe('data and helpers of a test belong to the test', () => {
  const ROWS = `export const rows = [{ text: 'ab', twice: 'abab' }];\n`;
  const testWithRows = (file: string) => `import { expect, test } from 'vitest';

import { repeatTwice } from './scenario-probe.ts';
import { rows } from '${file}';

test('should repeat every text twice', () => {
  for (const { text, twice } of rows) expect(repeatTwice(text)).toBe(twice);
});
`;

  for (const file of ['./test-support/scenario-rows.ts', './scenario-probe.cases.ts']) {
    test(`broken code is caught although the change has adjusted ${file} to it`, async ({ sandbox }) => {
      const rows = join(dirname(sandbox.probeTest), file);
      sandbox.commitToMain({ [rows]: ROWS, [sandbox.probeTest]: testWithRows(file) });
      sandbox.commitToChange({
        [sandbox.probeCode]: breakCode,
        [rows]: (current) => current.replace("'abab'", "'ababab'"),
      });

      await expectCaught(sandbox, 'scenario-probe.test.ts');
    });

    test(`code that keeps the behaviour passes together with a new row in ${file}`, async ({ sandbox }) => {
      const rows = join(dirname(sandbox.probeTest), file);
      sandbox.commitToMain({ [rows]: ROWS, [sandbox.probeTest]: testWithRows(file) });
      sandbox.commitToChange({
        [sandbox.probeCode]: (current) => current.replace('text + text', 'text.repeat(2)'),
        [rows]: (current) => current.replace(' }];', " }, { text: '', twice: '' }];"),
      });

      const { exitCode, output } = await runEarlierTests(sandbox);

      expect(exitCode, output).toBe(0);
    });
  }
});

test.describe('main is red because a test is wrong', () => {
  const RED_SCENARIO = scenarioText(PROBE.resolvedValue, BROKEN);

  test('a wrong unit test can be repaired without code, and it is named', async ({ sandbox }) => {
    const right = sandbox.read(sandbox.probeTest);
    sandbox.commitToMain({ [sandbox.probeTest]: adjustTest });
    sandbox.commitToChange({ [sandbox.probeTest]: right });

    const { exitCode, output } = await runEarlierTests(sandbox);

    expect(exitCode, output).toBe(0);
    expect(output).toContain('scenario-probe.test.ts');
    expect((await sandbox.run('node', 'checks/unit-tests.ts')).exitCode).toBe(0);
  });

  test('a wrong scenario can be repaired without code, and it is named', async ({ sandbox }) => {
    const right = sandbox.read(PROBE.resolvedScenario);
    sandbox.commitToMain({ [PROBE.resolvedScenario]: RED_SCENARIO });
    sandbox.commitToChange({ [PROBE.resolvedScenario]: right });

    const { exitCode, output } = await runEarlierTests(sandbox);

    expect(exitCode, output).toBe(0);
    expect(output).toContain('probe/01-resolved/value.spec.ts');
    expect((await sandbox.run('node', 'checks/scenarios.ts', '--base', 'main')).exitCode).toBe(0);
  });

  test('a repair together with code is judged by the old test', async ({ sandbox }) => {
    const right = sandbox.read(sandbox.probeTest);
    sandbox.commitToMain({ [sandbox.probeTest]: adjustTest });
    sandbox.commitToChange({ [sandbox.probeTest]: right, 'apps/server/scenario-change.txt': 'some code\n' });

    await expectCaught(sandbox, 'scenario-probe.test.ts');
  });

  test('a change without code that makes a good scenario wrong is still refused', async ({ sandbox }) => {
    sandbox.commitToChange({ [PROBE.resolvedScenario]: RED_SCENARIO });

    const { exitCode, output } = await sandbox.run('node', 'checks/scenarios.ts', '--base', 'main');

    expect(exitCode, output).not.toBe(0);
    expect(output).toContain('probe/01-resolved/value.spec.ts');
  });
});
